import { testTriples } from "./triple-search";
self.onmessage = ({ data }) => {
  try {
    self.postMessage({
      value: testTriples(data.points, data.outer, data.primary, data.total, data.inner, data.site),
    });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
