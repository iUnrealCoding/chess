import { createRecognizer, resolveOrientation, placementToFen } from "@scoriiu/fenshot";

type VisualBoardResult = {
  fen: string;
  placement: string;
  orientation: "white" | "black";
  meanConfidence: number;
  minConfidence: number;
  reliable: boolean;
  corners: { x0: number; y0: number; x1: number; y1: number };
  frame?: { width: number; height: number };
  plausible: boolean;
};

let recognizer: ReturnType<typeof createRecognizer> | null = null;
let recognizerPromise: Promise<ReturnType<typeof createRecognizer>> | null = null;

function getRecognizer(): Promise<ReturnType<typeof createRecognizer>> {
  if (recognizer) return Promise.resolve(recognizer);
  if (!recognizerPromise) {
    recognizerPromise = Promise.resolve(createRecognizer({
      modelUrl: chrome.runtime.getURL("models/chess-tiles-v2.onnx"),
      wasmPaths: chrome.runtime.getURL("ort/"),
    })).then(value => {
      recognizer = value;
      return value;
    }).catch(error => {
      recognizerPromise = null;
      throw error;
    });
  }
  return recognizerPromise;
}

export async function recognizeVisibleBoard(dataUrl: string, turn: "w" | "b"): Promise<VisualBoardResult | null> {
  const response = await fetch(dataUrl);
  if (!response.ok) throw new Error("Could not read the active-tab screenshot.");
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const model = await getRecognizer();
    const result = await model.recognize(bitmap);
    if (!result) return null;
    const oriented = resolveOrientation(result.placement);
    const placement = oriented.placement;
    return {
      placement,
      orientation: oriented.orientation,
      fen: placementToFen(placement, turn),
      meanConfidence: result.meanConfidence,
      minConfidence: result.minConfidence,
      reliable: result.reliable,
      corners: result.corners,
      frame: result.frame,
      plausible: result.plausible,
    };
  } finally {
    bitmap.close();
  }
}
