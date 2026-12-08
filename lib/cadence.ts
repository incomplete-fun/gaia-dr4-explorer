export function samplingWindow(times: number[], frequencies: number[]) {
  const offsets = times.map(t => 2 * Math.PI * (t - times[0]));
  return frequencies.map(f => {
    let cos = 0, sin = 0;
    for (const t of offsets) { cos += Math.cos(f*t); sin += Math.sin(f*t); }
    return (cos*cos + sin*sin) / (offsets.length ** 2);
  });
}

export function alternativePeaks(f: number[], power: number[], best: number, resolution: number) {
  const maxima = f.map((_,i)=>i).filter(i=>i>0 && i+1<f.length && power[i]>power[i-1] && power[i]>=power[i+1]);
  maxima.sort((i,j)=>power[j]-power[i]);
  const peaks = [best];
  for (const i of maxima) {
    if (peaks.every(p=>Math.abs(p-f[i])>=resolution)) peaks.push(f[i]);
    if (peaks.length === 5) break;
  }
  return peaks.slice(1);
}
