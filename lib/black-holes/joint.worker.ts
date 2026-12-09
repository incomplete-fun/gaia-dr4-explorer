import { jointMass } from "./joint";
self.onmessage = ({ data }) => {
  try {
    const { row, obs, rv, m1, error, light } = data;
    self.postMessage({
      value: [...new Set<number>([0, light])].map((f) => ({
        light: f,
        fit: jointMass(row, obs, rv, m1, error, f),
      })),
    });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
