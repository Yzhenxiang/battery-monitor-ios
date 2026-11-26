import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { KeyboardInput, useKeyboard } from "./mobile";
import { MINUTE, clock, number, outputWatts, watts, type Sample } from "./battery";

const SERIES = [
  { key: "volts", name: "电压", unit: "V", color: "#2777cb", value: (p: Sample) => p.volts },
  { key: "soc", name: "电量", unit: "%", color: "#198470", value: (p: Sample) => p.soc },
  { key: "amps", name: "电流", unit: "A", color: "#895ac4", value: (p: Sample) => p.detailed === false ? null : p.amps },
  { key: "watts", name: "实时功率", unit: "W", color: "#b36525", value: (p: Sample) => p.detailed === false ? null : watts(p) },
] as const;
const OUTPUT = { key: "output", name: "输出功率", unit: "W", color: "#b36525", value: (p: Sample) => p.detailed === false ? null : outputWatts(p) } as const;
type Series = typeof SERIES[number] | typeof OUTPUT;
export type Metric = "volts" | "amps" | "watts" | "output";

const FILTERS = [
  { key: "15", label: "15 分钟" }, { key: "60", label: "1 小时" }, { key: "240", label: "4 小时" },
  { key: "all", label: "全部" }, { key: "custom", label: "自定义" },
] as const;
type Filter = typeof FILTERS[number]["key"];

const LEFT = 54, RIGHT = 635, TOP = 20, BOTTOM = 181;
const GAP_LIMIT = 90_000;

function Graph({ points, series, from, to, time, onSelect, label }: {
  points: Sample[]; series: readonly Series[]; from: number; to: number; time: number; onSelect: (at: number) => void; label: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const hasData = points.some(p => series.some(s => s.value(p) !== null));
  const xPos = (at: number) => LEFT + (at - from) / Math.max(1, to - from) * (RIGHT - LEFT);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const styles = getComputedStyle(canvas);
    ctx.strokeStyle = styles.getPropertyValue("--line").trim();
    ctx.lineWidth = 1;
    for (let y = TOP; y <= BOTTOM; y += (BOTTOM - TOP) / 4) {
      ctx.beginPath(); ctx.moveTo(LEFT, y); ctx.lineTo(RIGHT, y); ctx.stroke();
    }
    ctx.font = "20px system-ui";
    ctx.fillStyle = styles.getPropertyValue("--muted").trim();
    ctx.textAlign = "left"; ctx.fillText(clock(from), LEFT, 218);
    ctx.textAlign = "right"; ctx.fillText(clock(to), RIGHT, 218);

    for (const [index, field] of series.entries()) {
      const samples = points.flatMap(p => { const v = field.value(p); return v === null ? [] : [v]; });
      if (!samples.length) continue;
      const min = Math.min(...samples), max = Math.max(...samples);
      const pad = Math.max((max - min) / 8, 0.05);
      const low = min - pad, high = max + pad;
      ctx.fillStyle = field.color;
      ctx.textAlign = index ? "left" : "right";
      const axisX = index ? RIGHT + 6 : LEFT - 6;
      ctx.fillText(number(high, field.unit === "W" ? 0 : 1), axisX, TOP + 12);
      ctx.fillText(number(low, field.unit === "W" ? 0 : 1), axisX, BOTTOM);
      ctx.strokeStyle = field.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      let previous: number | null = null;
      const yPos = (value: number) => BOTTOM - (value - low) / (high - low) * (BOTTOM - TOP);

      for (const p of points) {
        const value = field.value(p);
        if (value === null) { previous = null; continue; }
        const x = xPos(p.at), y = yPos(value);
        if (previous === null || p.at - previous > GAP_LIMIT) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        previous = p.at;
      }
      ctx.stroke();

      const focus = points.find(p => p.at === time);
      const value = focus && field.value(focus);
      if (value != null) {
        ctx.beginPath(); ctx.arc(xPos(time), yPos(value), 6, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (time >= from && time <= to) {
      ctx.strokeStyle = styles.getPropertyValue("--muted").trim();
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 7]);
      ctx.beginPath(); ctx.moveTo(xPos(time), TOP); ctx.lineTo(xPos(time), BOTTOM); ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [points, series, from, to, time]);

  function pick(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width * 700;
    onSelect(from + Math.max(0, Math.min(1, (x - LEFT) / (RIGHT - LEFT))) * (to - from));
  }

  return <section className="panel chart-panel">
    <div className="chart-title"><h3>{label}</h3><div className="legend">{series.map(s => <span key={s.key}><i style={{ background: s.color }} />{s.name} · {s.unit}</span>)}</div></div>
    {hasData ? <canvas width="700" height="233" ref={ref} className="chart-canvas" aria-label={label + "图表"} data-scroll-drag="ignore"
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); pick(event); }}
      onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event); }} />
      : <p className="empty-chart">这个时段暂无可用读数</p>}
  </section>;
}

function dateField(time: number) {
  return new Date(time + 8 * 3600000).toISOString().slice(0, 16).replace("T", " ");
}

function parseField(text: string) {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) return NaN;
  const result = Date.parse(text.replace(" ", "T") + ":00+08:00");
  return Number.isFinite(result) && dateField(result) === text ? result : NaN;
}

export function Trend({ points, initial }: { points: Sample[]; initial: Metric }) {
  const keyboard = useKeyboard();
  const [powerMode, setPowerMode] = useState<"net" | "out">(initial === "output" ? "out" : "net");
  const [filter, setFilter] = useState<Filter>("15");
  const [time, setTime] = useState<number | null>(null);
  const end = points.at(-1)?.at ?? Date.now();
  const [fromText, setFromText] = useState(() => dateField(end - 15 * MINUTE));
  const [toText, setToText] = useState(() => dateField(Math.ceil(end / MINUTE) * MINUTE));
  const [custom, setCustom] = useState<[number, number] | null>(null);
  const [error, setError] = useState("");
  const [from, to] = filter === "custom" && custom ? custom : [filter === "all" ? points[0]?.at ?? end - MINUTE : end - (Number(filter) || 15) * MINUTE, end];
  const visible = useMemo(() => points.filter(p => p.at >= from && p.at <= to), [points, from, to]);
  const chosen = time === null ? visible.at(-1) : visible.reduce<Sample | undefined>((best, p) => !best || Math.abs(p.at - time) < Math.abs(best.at - time) ? p : best, undefined);
  const power = powerMode === "out" ? OUTPUT : SERIES[3];
  const readout = [SERIES[0], SERIES[1], SERIES[2], power];
  const groups = [
    { id: "volts", label: "电压与电量", series: [SERIES[0], SERIES[1]] },
    { id: "amps", label: "电流趋势", series: [SERIES[2]] },
    { id: "watts", label: power.name + "趋势", series: [power] },
  ];
  const focus = initial === "output" ? "watts" : initial;
  const ordered = [...groups.filter(g => g.id === focus), ...groups.filter(g => g.id !== focus)];

  function apply() {
    keyboard.hide();
    const a = parseField(fromText), b = parseField(toText);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) {
      setError("请填写有效时间，开始时间必须早于结束时间。");
      return;
    }
    setCustom([a, b]); setTime(null); setError("");
  }

  return <>
    <div className="trend-filters" role="group" aria-label="趋势时段">{FILTERS.map(f => <button key={f.key} type="button" aria-pressed={f.key === filter} onClick={() => { keyboard.hide(); setFilter(f.key); setTime(null); }}>{f.label}</button>)}</div>
    {filter === "custom" && <section className="panel custom-range">
      <h3>自定义时间 <small>北京时间</small></h3>
      <label>开始<KeyboardInput aria-label="开始时间" value={fromText} onChange={e => setFromText(e.currentTarget.value)} placeholder="年-月-日 时:分" /></label>
      <label>结束<KeyboardInput aria-label="结束时间" value={toText} onChange={e => setToText(e.currentTarget.value)} placeholder="年-月-日 时:分" /></label>
      <button className="secondary" onClick={apply}>应用时段</button>{error && <p className="error" role="alert">{error}</p>}
    </section>}
    <div className="segmented power-mode" role="group" aria-label="功率口径"><button aria-pressed={powerMode === "net"} onClick={() => { keyboard.hide(); setPowerMode("net"); }}>实时功率</button><button aria-pressed={powerMode === "out"} onClick={() => { keyboard.hide(); setPowerMode("out"); }}>输出功率</button></div>
    <section className="trend-readout" aria-live="polite">
      <div className="between"><strong>选中时间</strong><span>{chosen ? clock(chosen.at) : "—"}</span></div>
      <div className="trend-values">{readout.map(s => { const v = chosen && s.value(chosen); return <div key={s.key}><span>{s.name}</span><strong>{v != null ? number(v, s.key === "volts" ? 2 : 1) : "—"} <small>{s.unit}</small></strong></div>; })}</div>
      {visible.length > 1 && <input aria-label="联动时间点" type="range" min={0} max={visible.length - 1} data-scroll-drag="ignore" value={Math.max(0, chosen ? visible.indexOf(chosen) : visible.length - 1)} onChange={e => setTime(visible[Number(e.currentTarget.value)].at)} />}
    </section>
    <p className="muted trend-tip">拖动任一图表或滑杆，同步查看同一时刻。</p>
    {ordered.map(g => <Graph key={g.id} points={visible} series={g.series} from={from} to={to} time={chosen?.at ?? from} onSelect={setTime} label={g.label} />)}
  </>;
}
