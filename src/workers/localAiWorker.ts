import {
  env,
  InterruptableStoppingCriteria,
  LogLevel,
  pipeline,
  TextStreamer,
  type TextGenerationPipeline,
} from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;
env.logLevel = LogLevel.ERROR;

export interface WorkerProgressInfo {
  status: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

export type WorkerInboundMessage =
  | {
      type: 'load';
      requestId: string;
      modelId: string;
    }
  | {
      type: 'generate';
      requestId: string;
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      enableThinking: boolean;
      maxNewTokens: number;
    }
  | {
      type: 'interrupt';
      requestId: string;
    };

export type WorkerOutboundMessage =
  | {
      type: 'load_progress';
      requestId: string;
      info: WorkerProgressInfo;
    }
  | {
      type: 'load_done';
      requestId: string;
    }
  | {
      type: 'load_error';
      requestId: string;
      error: string;
    }
  | {
      type: 'stream_piece';
      requestId: string;
      piece: string;
    }
  | {
      type: 'generate_done';
      requestId: string;
      extractedRaw: string;
      aborted: boolean;
    }
  | {
      type: 'generate_error';
      requestId: string;
      error: string;
      aborted: boolean;
    };

interface WorkerScopeLike {
  postMessage(message: WorkerOutboundMessage): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<WorkerInboundMessage>) => void
  ): void;
}

const workerScope = self as unknown as WorkerScopeLike;

let generatorInstance: TextGenerationPipeline | null = null;
let loadPromise: Promise<TextGenerationPipeline> | null = null;
let activeRequestId: string | null = null;
let activeStoppingCriteria: InterruptableStoppingCriteria | null = null;
const abortedRequests = new Set<string>();

async function ensureModelLoaded(
  requestId: string,
  modelId: string
): Promise<TextGenerationPipeline> {
  if (generatorInstance) {
    return generatorInstance;
  }
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = pipeline('text-generation', modelId, {
    device: 'wasm',
    dtype: 'q4',
    progress_callback: (info) => {
      const payload: WorkerProgressInfo = {
        status: String(info.status ?? ''),
        file: 'file' in info && typeof info.file === 'string' ? info.file : undefined,
        progress:
          'progress' in info && typeof info.progress === 'number' ? info.progress : undefined,
        loaded: 'loaded' in info && typeof info.loaded === 'number' ? info.loaded : undefined,
        total: 'total' in info && typeof info.total === 'number' ? info.total : undefined,
      };
      workerScope.postMessage({
        type: 'load_progress',
        requestId,
        info: payload,
      });
    },
  });

  try {
    generatorInstance = await loadPromise;
    return generatorInstance;
  } finally {
    loadPromise = null;
  }
}

workerScope.addEventListener('message', async (event) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'interrupt') {
    abortedRequests.add(msg.requestId);
    if (activeRequestId === msg.requestId && activeStoppingCriteria) {
      activeStoppingCriteria.interrupt();
    }
    return;
  }

  if (msg.type === 'load') {
    try {
      await ensureModelLoaded(msg.requestId, msg.modelId);
      workerScope.postMessage({
        type: 'load_done',
        requestId: msg.requestId,
      });
    } catch (err) {
      workerScope.postMessage({
        type: 'load_error',
        requestId: msg.requestId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  if (msg.type === 'generate') {
    const { requestId, messages, enableThinking, maxNewTokens } = msg;
    if (!generatorInstance) {
      workerScope.postMessage({
        type: 'generate_error',
        requestId,
        error: 'Model not loaded in worker',
        aborted: false,
      });
      return;
    }

    const stoppingCriteria = new InterruptableStoppingCriteria();
    activeRequestId = requestId;
    activeStoppingCriteria = stoppingCriteria;

    if (abortedRequests.has(requestId)) {
      stoppingCriteria.interrupt();
    }

    const streamer = new TextStreamer(generatorInstance.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (piece: string) => {
        if (!piece || abortedRequests.has(requestId)) return;
        workerScope.postMessage({
          type: 'stream_piece',
          requestId,
          piece,
        });
      },
    });

    try {
      const output = await generatorInstance(messages, {
        max_new_tokens: maxNewTokens,
        do_sample: true,
        temperature: enableThinking ? 0.6 : 0.7,
        top_k: 20,
        top_p: enableThinking ? 0.95 : 0.8,
        repetition_penalty: enableThinking ? 1.1 : 1.15,
        tokenizer_encode_kwargs: {
          enable_thinking: enableThinking,
        },
        streamer,
        stopping_criteria: [stoppingCriteria],
      });

      let extractedRaw = '';
      const firstItem = Array.isArray(output) ? output[0] : undefined;
      if (firstItem && Array.isArray(firstItem.generated_text)) {
        const lastMsg = firstItem.generated_text[firstItem.generated_text.length - 1];
        if (lastMsg && typeof lastMsg.content === 'string') {
          extractedRaw = lastMsg.content;
        }
      }

      workerScope.postMessage({
        type: 'generate_done',
        requestId,
        extractedRaw,
        aborted: abortedRequests.has(requestId),
      });
    } catch (err) {
      workerScope.postMessage({
        type: 'generate_error',
        requestId,
        error: err instanceof Error ? err.message : String(err),
        aborted: abortedRequests.has(requestId),
      });
    } finally {
      if (activeRequestId === requestId) {
        activeRequestId = null;
        activeStoppingCriteria = null;
      }
      abortedRequests.delete(requestId);
    }
  }
});
