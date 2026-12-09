import { fitLens } from "./lens-fit";
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ value: fitLens(data.event, data.photo, data.sky, data.ra, data.dec) });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
