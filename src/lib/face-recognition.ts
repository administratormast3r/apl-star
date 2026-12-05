import * as faceapi from 'face-api.js';

let modelsLoaded = false;
let loadingPromise: Promise<void> | null = null;

export async function loadFaceModels(): Promise<void> {
  if (modelsLoaded) return;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const MODEL_URL = '/models';
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);
    modelsLoaded = true;
  })();

  return loadingPromise;
}

export interface FaceDetectionOutput {
  descriptor: number[];
  box: { x: number; y: number; width: number; height: number };
  score: number;
}

export async function getFaceDescriptor(
  input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
): Promise<FaceDetectionOutput | null> {
  await loadFaceModels();
  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.45,
  });

  const detection = await faceapi
    .detectSingleFace(input, options)
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection) {
    return null;
  }

  const { x, y, width, height } = detection.detection.box;
  return {
    descriptor: Array.from(detection.descriptor),
    box: { x, y, width, height },
    score: detection.detection.score,
  };
}

export function compareFaces(
  descriptor1: number[] | Float32Array,
  descriptor2: number[] | Float32Array
): { distance: number; matched: boolean } {
  const arr1 = descriptor1 instanceof Float32Array ? descriptor1 : new Float32Array(descriptor1);
  const arr2 = descriptor2 instanceof Float32Array ? descriptor2 : new Float32Array(descriptor2);

  if (arr1.length !== arr2.length || arr1.length === 0) {
    return { distance: 99, matched: false };
  }

  const distance = faceapi.euclideanDistance(arr1, arr2);
  return {
    distance: Number(distance.toFixed(4)),
    matched: distance <= 0.6,
  };
}

export function averageFaceDescriptors(descriptors: number[][]): number[] {
  if (descriptors.length === 0) return [];
  const len = descriptors[0].length;
  const avg = new Array<number>(len).fill(0);
  for (const d of descriptors) {
    for (let i = 0; i < len; i++) {
      avg[i] += d[i] || 0;
    }
  }
  for (let i = 0; i < len; i++) {
    avg[i] = Number((avg[i] / descriptors.length).toFixed(6));
  }
  return avg;
}
