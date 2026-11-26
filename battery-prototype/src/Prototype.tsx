import { useState, type PropsWithChildren, type ReactNode } from "react";
import {
  ActivityLogIcon, ArrowLeftIcon, ArrowRightIcon, BarChartIcon, BellIcon, CheckIcon, ChevronRightIcon, ClockIcon,
  Component1Icon, DashboardIcon, DownloadIcon, GearIcon, InfoCircledIcon, LapTimerIcon, LightningBoltIcon,
  Link2Icon, MobileIcon, PlusIcon, ReloadIcon, SewingPinIcon, SpeakerLoudIcon,
} from "@radix-ui/react-icons";
import { BottomSheet, KeyboardInput, MobileScroll, useKeyboard } from "./mobile";
import { ALERTS, DEVICES, chargeOutcome, clock, day, difference, duration, learnRange, number, outputWatts, readClock, watts, type AppSettings, type Charge, type Ride, type Sample } from "./battery";
import { Trend, type Metric } from "./Trend";
import { useBattery } from "./replay";

type Battery = ReturnType<typeof useBattery>;
type Icon = typeof DashboardIcon;
type Tab = "monitor" | "ride" | "charge" | "alerts" | "settings";
type Route = { type: "trend"; metric: Metric } | { type: "big" } | { type: "widget" } | { type: "analysis" } | { type: "rideDetail"; ride: Ride } | { type: "chargeDetail"; charge: Charge };
type Sheet = "devices" | "replay" | "alertReplay" | "location" | "reset" | "log" | "help" | "widgetHelp" | "speedLimit" | "stopPower" | "stopTime";

const TABS: { id: Tab; title: string; icon: Icon }[] = [
  { id: "monitor", title: "监测", icon: DashboardIcon }, { id: "ride", title: "骑行", icon: LapTimerIcon },
  { id: "charge", title: "充电", icon: LightningBoltIcon }, { id: "alerts", title: "告警", icon: BellIcon },
  { id: "settings", title: "设置", icon: GearIcon },
];
const TOOLS = { devices: "设备管理", replay: "演示场景", alertReplay: "告警场景回放", location: "位置权限演示", reset: "恢复默认设置", log: "异常日志预览", help: "使用说明", widgetHelp: "添加到桌面", speedLimit: "大屏速度表上限", stopPower: "自动结束功率", stopTime: "自动结束时间" };
const APP_THEME = [{ id: "system", label: "自动" }, { id: "light", label: "浅色" }, { id: "dark", label: "深色" }] as const;
const RIDE_THEME = [{ id: "system", label: "自动" }, { id: "light", label: "浅色" }, { id: "dark", label: "暗色" }, { id: "aurora", label: "极光" }] as const;
const VIEWS = [{ id: "simple", label: "简洁" }, { id: "pro", label: "专业" }] as const;
const signedPower = (p: Sample | null) => p ? (watts(p) > 0 ? "+" : "") + number(watts(p)) : "—";
const STATUSES = { ready: "已连接", broadcast: "收到广播", sync: "同步中", waiting: "等待读数", stale: "读数过期", none: "未绑定" };

function Section({ title, children, action }: PropsWithChildren<{ title: string; action?: ReactNode }>) {
  return <section className="section"><div className="section-title"><h2>{title}</h2>{action}</div>{children}</section>;
}

function NavRow({ label, note, icon: Image, value, onClick, danger }: { label: string; note?: string; icon?: Icon; value?: string; onClick: () => void; danger?: boolean }) {
  return <button className={`nav-row ${danger ? "danger" : ""}`} onClick={onClick}>
    {Image && <span className="row-icon"><Image /></span> }
    <span className="row-copy"><strong>{label}</strong>{note && <small>{note}</small>}</span>
    {value && <span className="row-value">{value}</span> }<ChevronRightIcon className="chevron" />
  </button>;
}

function Toggle({ label, note, on, flip, disabled }: { label: string; note?: string; on: boolean; flip: (v: boolean) => void; disabled?: boolean }) {
  return <div className="setting-row"><span className="row-copy"><strong>{label}</strong>{note && <small>{note}</small>}</span><button type="button" role="switch" className="switch" aria-label={label} aria-checked={on} disabled={disabled} onClick={() => flip(!on)}><span /></button></div>;
}

function Choice<T extends string>({ label, choices, value, change }: { label: string; choices: readonly { id: T; label: string }[]; value: T; change: (value: T) => void }) {
  return <div className="choice-row"><strong>{label}</strong><div className="segmented" role="group" aria-label={label}>
    {choices.map(c => <button key={c.id} aria-pressed={c.id === value} onClick={() => change(c.id)}>{c.label}</button>)}
  </div></div>;
}

function MetricCard({ label, value, unit, note, action }: { label: string; value: string; unit?: string; note?: string; action?: () => void }) {
  const data = <><span className="metric-label">{label}{action && <ChevronRightIcon />}</span><strong>{value}<small>{value === "—" ? "" : unit}</small></strong>{note && <span className="metric-note">{note}</span>}</>;
  return action ? <button className="metric metric-button" onClick={action}>{data}</button> : <div className="metric">{data}</div>;
}

function Empty({ icon: Image = InfoCircledIcon, title, note, children }: PropsWithChildren<{ icon?: Icon; title: string; note: string }>) {
  return <div className="empty"><span className="empty-icon"><Image /></span><strong>{title}</strong><p>{note}</p>{children}</div>;
}

function BatteryLine({ percent }: { percent: number }) {
  return <div className="battery-segments" aria-hidden="true">
    {Array.from({ length: 20 }, (_, i) => <i key={i}><b style={{ width: Math.max(0, Math.min(100, (percent - i * 5) * 20)) + "%" }} /></i>)}
  </div>;
}

function formatted(p: Sample | null, get: (sample: Sample) => number, places = 1) {
  return p ? number(get(p), places) : "—";
}

function Monitor({ b, go, open }: { b: Battery; go: (route: Route) => void; open: (sheet: Sheet) => void }) {
  const p = b.current;
  const detailed = b.hasDetails ? p : null;
  const pro = b.settings.dashboard === "pro";
  const device = DEVICES.find(x => x.id === b.binding);
  const status = b.status;
  const learned = learnRange(b.records, detailed?.remaining ?? null);
  const stale = status === "stale" || (status === "sync" && !!p);
  const direction = !detailed || stale ? "" : detailed.amps < -0.08 ? "放电中" : detailed.amps > 0.08 ? (detailed.regeneration ? "动能回收中" : "充电中") : "静置";
  return <>
    <button className="connection-strip" onClick={() => open("devices")} aria-label="设备与连接">
      <span className={`connection-icon ${status === "stale" ? "stale" : ""}`}><Link2Icon /></span>
      <span className="device-copy"><strong>{device?.name ?? "添加你的电池"}</strong><small>{device ? (b.manualPause ? "已手动断开，自动连接已暂停" : !b.nearby ? "设备不在蓝牙范围内" : device.id) : "绑定演示设备后查看数据"}</small></span>
      <span className={`status-pill ${status}`}><i />{STATUSES[status]}</span><ChevronRightIcon />
    </button>

    <section className={`hero-card power-card ${stale ? "hero-stale" : ""}`} aria-label="电池功率与压差">
      <div className="between"><span className="hero-kicker"><LightningBoltIcon /> 电池输出功率</span>{direction && <span className="direction">{direction}</span>}</div>
      <button className="hero-number hero-power" aria-label="打开输出功率趋势" onClick={() => go({ type: "trend", metric: "output" })}>
        <span data-testid="hero-output">{formatted(detailed, outputWatts)}{detailed && <small> W</small>}</span><ChevronRightIcon />
      </button>
      <div className="power-secondary">
        <button className="power-stat" onClick={() => go({ type: "trend", metric: "watts" })}><span>实时功率 <ChevronRightIcon /></span><strong data-testid="hero-net">{signedPower(detailed)}{detailed && <small> W</small>}</strong></button>
        <div className="power-stat"><span>单体压差</span><strong data-testid="hero-delta">{formatted(detailed, difference, 0)}{detailed && <small> mV</small>}</strong></div>
      </div>
      <div className="power-foot"><span>{detailed && !stale && detailed.amps > 0.08 ? (detailed.regeneration ? "刹车回充时无对外输出" : "充电时无对外输出") : "实时功率：充电为正、放电为负"}</span>
        <div className={stale ? "age stale-ink" : "age"}><ClockIcon /><span>{detailed ? `${stale ? "上次" : "采集"} ${readClock(detailed.at)}` : "等待详细读数"}</span></div></div>
    </section>
    {status === "broadcast" && <p className="notice"><InfoCircledIcon /> 广播只提供电量和电压。功率、压差需连接后读取。</p>}
    <div className="main-actions">
      <button className="primary" onClick={() => b.binding ? b.sync() : open("devices")} disabled={status === "sync"}>{b.binding ? <ReloadIcon /> : <PlusIcon />}{status === "sync" ? "正在采集…" : b.binding ? "重新采集" : "绑定电池"}</button>
      <button className="secondary icon-button" onClick={() => b.voice(p && !stale ? `剩余电量百分之${p.soc}` : "暂无可播报的新鲜电量读数")} aria-label="播报当前电量"><SpeakerLoudIcon /></button>
    </div>

    <Section title="电池数据" action={<button className="text-button" onClick={() => b.change("dashboard", pro ? "simple" : "pro")}>{pro ? "简洁视图" : "专业视图"} <ChevronRightIcon /></button>}>
      <div className="metrics">
        <MetricCard label="电流" value={formatted(detailed, x => x.amps, 2)} unit="A" action={() => go({ type: "trend", metric: "amps" })} />
        <MetricCard label="总电压" value={formatted(p, x => x.volts, 2)} unit="V" action={() => go({ type: "trend", metric: "volts" })} />
        <MetricCard label="剩余电量" value={formatted(p, x => x.soc)} unit="%" />
      </div>
      {pro && <>
        <div className="metrics more-metrics">
          <MetricCard label="累计电量" value={formatted(detailed, x => x.cumulative)} unit="Ah" />
          <MetricCard label="额定容量" value={formatted(detailed, x => x.rated, 0)} unit="Ah" />
          <MetricCard label="剩余容量" value={formatted(detailed, x => x.remaining, 2)} unit="Ah" />
          <MetricCard label="循环次数" value={formatted(detailed, x => x.cycles, 0)} unit="次" />
          <MetricCard label="健康度" value={formatted(detailed, x => x.soh, 0)} unit="%" />
          <MetricCard label="信号强度" value={formatted(p, x => x.rss, 0)} unit="dBm" />
        </div>
        <Section title="单体电压">
          <div className="metrics">
            <MetricCard label="最高单体" value={formatted(detailed, x => x.cellMax, 3)} unit="V" note={detailed ? `第 ${detailed.cellMaxIndex} 串` : ""} />
            <MetricCard label="最低单体" value={formatted(detailed, x => x.cellMin, 3)} unit="V" note={detailed ? `第 ${detailed.cellMinIndex} 串` : ""} />
            <MetricCard label="单体压差" value={formatted(detailed, difference, 0)} unit="mV" />
          </div>
        </Section>
        <Section title="温度" action={<small className="muted">{detailed ? `最高 ${number(detailed.tempMax)} °C` : "未采集"}</small>}>
          <div className="metrics">{["电芯", "环境", "MOS", "探针 1", "探针 2", "探针 3"].map((name, i) => <MetricCard key={name} label={name} value={formatted(detailed, x => x.temps[i])} unit="°C" />)}</div>
        </Section>
      </>}
      {stale && detailed && <p className="section-note stale-ink">上述数据为上次有效读数。</p>}
    </Section>

    <div className="panel rows">
      <NavRow label="历史趋势" note="实时功率、输出功率、电流与电压" icon={ActivityLogIcon} onClick={() => go({ type: "trend", metric: "volts" })} />
      <NavRow label="桌面小组件" note="查看桌面显示与过期状态" icon={Component1Icon} onClick={() => go({ type: "widget" })} />
      <NavRow label="电池分析" note={learned ? `示例续航约 ${number(learned.km, 0)} 公里` : "健康度、压差与采集完整度"} icon={BarChartIcon} onClick={() => go({ type: "analysis" })} />
    </div>
    <div className="panel rows secondary-rows">
      <NavRow label="使用说明" icon={InfoCircledIcon} onClick={() => open("help")} />
      <NavRow label="异常日志" icon={DownloadIcon} onClick={() => open("log")} />
    </div>
  </>;
}

function RouteMap({ length }: { length: number }) {
  const visual = (el: HTMLCanvasElement | null) => {
    if (!el) return;
    const c = el.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, 670, 260);
    c.strokeStyle = "#8fbaad55"; c.lineWidth = 1;
    for (let x = 32; x < 670; x += 40) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 260); c.stroke(); }
    for (let y = 22; y < 260; y += 40) { c.beginPath(); c.moveTo(0, y); c.lineTo(670, y); c.stroke(); }
    const points = [[82,190],[146,167],[167,120],[242,89],[279,101],[327,63],[416,72],[470,117],[533,109],[587,47]];
    c.lineWidth = 7; c.lineJoin = "round"; c.lineCap = "round"; c.strokeStyle = "#1f8776";
    c.beginPath(); points.forEach(([x,y], i) => i ? c.lineTo(x,y) : c.moveTo(x,y)); c.stroke();
    for (const [x,y] of [points[0], points[points.length - 1]]) {
      c.beginPath(); c.fillStyle = "#ffffff"; c.arc(x,y,10,0,Math.PI * 2); c.fill(); c.stroke();
    }
  };
  return <figure className="route-map"><canvas width="670" height="260" ref={visual} aria-label="演示骑行轨迹" /><figcaption><SewingPinIcon /> 回放轨迹<span>{number(length, 2)} km</span></figcaption></figure>;
}

/** 方法描述：用 Wh 展示回收电能，辅以 Ah 便于和容量对照。
 * @param ride 当前骑行或已保存的历史记录
 * @return 骑行回收统计
 */
function RecoveryReadout({ ride }: { ride: Ride }) {
  return <div className="recovery-readout"><span><LightningBoltIcon /> 动能回收</span><strong data-testid="ride-recovery">{ride.recoveredWh == null || ride.recoveredAh == null ? "未记录" : <>{number(ride.recoveredWh, 2)} Wh <small>· {number(ride.recoveredAh, 3)} Ah</small></>}</strong></div>;
}

function RidePage({ b, go, open, goSettings }: { b: Battery; go: (route: Route) => void; open: (sheet: Sheet) => void; goSettings: () => void }) {
  const ride = b.activeRide;
  const learned = learnRange(b.records, b.hasDetails ? b.current?.remaining ?? null : null);
  function start(automatic: boolean) {
    if (!b.startRide()) return;
    if (automatic) b.toast("已识别起步，开始骑行记录");
    if (b.settings.autoBig) go({ type: "big" });
  }
  return <>
    <section className="panel motion-panel">
      <div className="between"><span className="eyebrow"><LapTimerIcon /> 骑行记录</span><span className={`status-pill ${ride ? "ready" : "waiting"}`}><i />{ride ? "记录中" : "等待骑行"}</span></div>
      <strong className="time-number">{duration(ride?.seconds ?? 0)}</strong>
      <p className="muted">{ride ? "回放时长" : "开始后统计里程和耗电"}</p>
      <div className="metrics">
        <MetricCard label="速度" value={b.activeSpeed != null ? number(b.activeSpeed) : "—"} unit="km/h" />
        <MetricCard label="里程" value={ride?.distance != null ? number(ride.distance, 2) : "—"} unit="km" />
        <MetricCard label="本次耗电" value={ride ? number(ride.ah, 2) : "—"} unit="Ah" />
      </div>
      {ride && <RecoveryReadout ride={ride} />}
      {ride ? <div className="action-stack">
        <button className="primary" onClick={b.progressRide}>回放 3 分钟骑行</button>
        <button className="secondary" onClick={b.recover}>模拟刹车回收</button>
        <div className="two-actions"><button className="secondary" onClick={() => b.park()}>模拟停车</button><button className="secondary" onClick={() => b.finishRide()}>手动结束</button></div>
        <button className="secondary" onClick={() => b.park(true)}>模拟停车接电</button>
      </div> : <div className="action-stack">
        <button className="primary" onClick={() => b.settings.rideRecording ? start(false) : goSettings()}>{b.settings.rideRecording ? "开始骑行" : "打开骑行记录设置"}</button>
        {b.settings.rideRecording && <button className="secondary" onClick={() => start(true)}>模拟起步</button>}
      </div>}
    </section>
    <div className="panel rows"><NavRow label="进入骑行大屏" note="突出车速、电量和时长" icon={MobileIcon} onClick={() => go({ type: "big" })} />
      <NavRow label="位置权限" note={b.location === "allowed" ? "已允许演示定位" : "未提供定位，不会生成轨迹"} icon={SewingPinIcon} onClick={() => open("location")} /></div>
    {ride?.route && ride.distance && <RouteMap length={ride.distance} />}
    <Section title="续航学习">
      <div className="panel learning"><div><strong>{learned ? `${number(learned.km, 0)} 公里` : "学习中"}</strong><p>{learned ? `${number(learned.perAh, 2)} km/Ah · ${learned.count} 条有效记录` : "完成至少两次有效骑行后开始估算。"}</p></div><ActivityLogIcon /></div>
    </Section>
    <Section title="骑行历史" action={<small className="muted">{b.records.length} 条</small>}>
      <div className="panel rows">{b.records.length ? b.records.map(r => <NavRow key={r.start} label={r.distance == null ? "骑行 · 无定位" : `骑行 ${number(r.distance, 2)} km`} note={`${day(r.start)} ${clock(r.start)} · ${duration(r.seconds)} · ${r.ending === "auto" ? "自动结束" : "手动结束"}`} value={`${number(r.ah, 2)} Ah`} onClick={() => go({ type: "rideDetail", ride: r })} />)
        : <Empty icon={LapTimerIcon} title="暂无骑行记录" note="完成一次骑行，记录会出现在这里。" />}</div>
    </Section>
  </>;
}

function RideBig({ b, close }: { b: Battery; close: () => void }) {
  const ride = b.activeRide;
  const reading = b.current;
  const detailed = b.hasDetails ? reading : null;
  const percent = b.activeSpeed == null ? 0 : Math.min(100, 100 * b.activeSpeed / b.settings.speedLimit);
  const theme = b.settings.rideTheme === "system" ? b.settings.theme : b.settings.rideTheme;
  return <div className="big-ride" data-ride-theme={theme}>
    <div className="between"><span className="eyebrow"><LapTimerIcon /> 骑行仪表</span><span className="status-pill">{b.settings.keepAwake ? "常亮 · 演示" : "屏幕常亮关闭"}</span></div>
    <p className="speed-label">当前速度</p><div className="speed-value">{b.activeSpeed == null ? "—" : number(b.activeSpeed)}</div><p className="speed-unit">km/h</p>
    <BatteryLine percent={percent} /><div className="hero-axis"><span>0</span><span>速度表上限 {b.settings.speedLimit} km/h</span></div>
    <div className="metrics big-metrics">
      <MetricCard label="输出功率" value={formatted(detailed, outputWatts)} unit="W" />
      <MetricCard label="实时功率" value={signedPower(detailed)} unit="W" />
      <MetricCard label="单体压差" value={formatted(detailed, difference, 0)} unit="mV" />
      <MetricCard label="里程" value={ride?.distance != null ? number(ride.distance, 2) : "—"} unit="km" />
      <MetricCard label="骑行时长" value={duration(ride?.seconds ?? 0)} />
      <MetricCard label="剩余电量" value={formatted(reading, x => x.soc)} unit="%" />
    </div>
    {ride && <RecoveryReadout ride={ride} />}
    <p className="muted">{b.location === "allowed" ? "位置来自本地模拟回放" : "未允许定位，暂不显示速度和里程"}</p>
    {ride ? <div className="action-stack"><button className="primary" onClick={b.progressRide}>回放 3 分钟骑行</button><button className="secondary" onClick={b.recover}>模拟刹车回收</button><div className="two-actions">
      <button className="secondary" onClick={() => { if (b.park()) close(); }}>模拟停车</button><button className="secondary" onClick={() => { b.finishRide(); close(); }}>手动结束</button>
    </div><button className="secondary" onClick={() => { if (b.park(true)) close(); }}>模拟停车接电</button></div> : <button className="primary" onClick={b.startRide}>开始骑行</button>}
  </div>;
}

function ChargePage({ b, go }: { b: Battery; go: (route: Route) => void }) {
  const seconds = b.charging?.seconds ?? 0;
  const outcome = chargeOutcome(seconds, false, false);
  const confirmed = outcome.phase === "confirmed";
  return <>
    <section className="panel motion-panel">
      <div className="between"><span className="eyebrow"><LightningBoltIcon /> 充电识别</span><span className={`status-pill ${confirmed ? "ready" : "waiting"}`}><i />{confirmed ? "充电已确认" : b.charging ? "等待确认" : "待机"}</span></div>
      <strong className="time-number">{b.charging ? duration(seconds) : "00:00"}</strong>
      <p className="muted">{b.charging ? `充入量 ${confirmed ? number(outcome.ah, 2) + " Ah" : "将在满 3 分钟后确认"}` : "持续充电满 3 分钟才会记录。"}</p>
      {b.charging && <BatteryLine percent={Math.min(100, seconds / 180 * 100)} />}
      <div className="action-stack">
        {b.charging ? <>
          <button className="primary" onClick={() => b.advanceCharge(60)}>推进 1 分钟</button>
          <div className="two-actions"><button className="secondary" onClick={() => b.advanceCharge(180)}>推进 3 分钟</button><button className="secondary" onClick={b.finishCharge}>结束充电</button></div>
        </> : <><button className="primary" onClick={b.startCharge}>回放持续充电</button><button className="secondary" onClick={b.brake}>模拟刹车回流</button></>}
      </div>
      {b.chargingMessage && <p className="notice inline-notice" role="status">{b.chargingMessage}</p>}
    </section>
    <Section title="充电历史" action={<small className="muted">{b.charges.length} 条</small>}>
      <div className="panel rows">{b.charges.length ? b.charges.map(c => <NavRow key={c.start} label={`充入 ${number(c.ah, 2)} Ah`} note={`${day(c.start)} ${clock(c.start)}–${clock(c.end)}`} value={duration(c.seconds)} onClick={() => go({ type: "chargeDetail", charge: c })} />)
        : <Empty icon={LightningBoltIcon} title="暂无充电记录" note="回放并结束一次已确认的充电，会生成记录。" />}</div>
    </Section>
  </>;
}

function AlertsPage({ b, open }: { b: Battery; open: (sheet: Sheet) => void }) {
  return <>
    <div className="panel feature-callout"><BellIcon /><div><strong>只用新鲜读数判断</strong><p>断连或数据过期时保留已有事件，不产生新告警。</p></div></div>
    <Section title="事件记录" action={<button className="text-button" onClick={b.showLow}>模拟低电量</button>}>
      <div className="panel rows">{b.activity.length ? b.activity.map(a => <div className="event-row" key={a.id + a.at}><span className="event-icon"><BellIcon /></span><span className="row-copy"><strong>{b.alertName(a)}</strong><small>{day(a.at)} {clock(a.at)} · 本地回放</small></span></div>)
        : <Empty icon={BellIcon} title="暂无告警" note="可先回放一次低电量，查看事件与语音提示。" />}</div>
    </Section>
    <Section title="语音播报">
      <div className="panel rows"><Toggle label="低电量语音提醒" note="浏览器支持本地中文语音时朗读" on={b.settings.voice} flip={v => b.change("voice", v)} />
        <NavRow label="试听低电量提醒" icon={SpeakerLoudIcon} onClick={() => b.voice("电量偏低，剩余百分之十二")} /></div>
    </Section>
    <Section title="七类告警" action={<button className="text-button" onClick={() => open("alertReplay")}>回放其他告警</button>}>
      <div className="panel rows">{ALERTS.map(a => <Toggle key={a.id} label={a.name} note={a.condition} on={b.settings.alerts[a.id] !== false} flip={v => b.change("alerts", { ...b.settings.alerts, [a.id]: v })} />)}</div>
      <p className="section-note">上述阈值仅用于演示，不能作为真实电池的保护标准。</p>
    </Section>
  </>;
}

function SettingsPage({ b, open, go }: { b: Battery; open: (sheet: Sheet) => void; go: (route: Route) => void }) {
  const s = b.settings;
  return <>
    <Section title="外观与显示">
      <div className="panel rows">
        <Choice label="主题模式" choices={APP_THEME} value={s.theme} change={v => b.change("theme", v)} />
        <Choice label="仪表盘视图" choices={VIEWS} value={s.dashboard} change={v => b.change("dashboard", v)} />
        <Choice label="骑行大屏显示模式" choices={RIDE_THEME} value={s.rideTheme} change={v => b.change("rideTheme", v)} />
        <Toggle label="屏幕常亮" note="在骑行大屏显示当前常亮设置" on={s.keepAwake} flip={v => b.change("keepAwake", v)} />
        <NavRow label="大屏速度表上限" value={s.speedLimit + " km/h"} onClick={() => open("speedLimit")} />
      </div>
    </Section>
    <Section title="骑行记录">
      <div className="panel rows">
        <Toggle label="骑行记录" note="允许记录里程、时长和耗电量" on={s.rideRecording} flip={v => b.change("rideRecording", v)} />
        <Toggle label="停车自动结束" note="低功率停车，或充电稳定且位置静止时结算" on={s.autoStop} flip={v => b.change("autoStop", v)} disabled={!s.rideRecording} />
        <NavRow label="自动结束功率" value={s.stopPower + " W"} onClick={() => open("stopPower")} />
        <NavRow label="自动结束时间" value={s.stopTime + " 秒"} onClick={() => open("stopTime")} />
      </div>
    </Section>
    <Section title="位置与自动化">
      <div className="panel rows">
        <Toggle label="记录骑行轨迹" note={b.location === "allowed" ? "保留演示路线和里程" : "需要先允许位置权限"} on={s.route} flip={v => { b.change("route", v); if (v && b.location !== "allowed") open("location"); }} />
        <Toggle label="后台允许使用位置" note="只演示授权状态，不调用系统定位" on={s.backgroundLocation} disabled={!s.route || b.location !== "allowed"} flip={v => b.change("backgroundLocation", v)} />
        <NavRow label="位置权限" value={b.location === "allowed" ? "已允许" : b.location === "denied" ? "已拒绝" : "去开启"} onClick={() => open("location")} />
        <Toggle label="骑行自动进入大屏" on={s.autoBig} flip={v => b.change("autoBig", v)} />
      </div>
    </Section>
    <Section title="连接与桌面">
      <div className="panel rows">
        <NavRow label="设备管理" value={b.binding ?? "未绑定"} onClick={() => open("devices")} />
        <Toggle label="靠近自动连接" on={s.autoConnect} flip={v => b.change("autoConnect", v)} />
        <Toggle label="断线自动重连" on={s.reconnect} flip={v => b.change("reconnect", v)} />
        <NavRow label="开机恢复与后台采集" note="真机验证项 · 原型只演示断线恢复" onClick={() => open("help")} />
        <NavRow label="桌面小组件" onClick={() => go({ type: "widget" })} />
      </div>
    </Section>
    <div className="panel rows"><NavRow label="恢复默认设置" note="保留绑定和已有记录" onClick={() => open("reset")} danger /></div>
    <p className="section-note">个人使用 · 所有原型数据保存在此浏览器</p>
  </>;
}

function WidgetPage({ b, activate, help }: { b: Battery; activate: () => void; help: () => void }) {
  const p = b.hasDetails ? b.current : null;
  const name = DEVICES.find(device => device.id === b.binding)?.name ?? "我的电池";
  const stale = b.status === "stale" || b.status === "sync";
  const copy = !b.binding ? "添加电池" : p ? stale ? "过期" : "采集" : "等待详细读数";
  return <>
    <div className="widget-stage">
      <span className="widget-caption"><Component1Icon /> 桌面预览 · 小号</span>
      <button className={`widget-tile ${stale ? "widget-stale" : ""}`} onClick={activate} aria-label="从小组件打开监测">
        <span className="widget-name"><LightningBoltIcon /> {name} · 输出功率</span>
        <strong data-testid="widget-output">{formatted(p, outputWatts)}{p && <small> W</small>}</strong>
        <span className="widget-metric-line"><span>实时功率</span><strong>{p ? signedPower(p) + " W" : "—"}</strong></span>
        <span className="widget-metric-line"><span>单体压差</span><strong>{p ? difference(p) + " mV" : "—"}</strong></span>
        <span className="widget-age">{copy}{p && ` · ${readClock(p.at)}`}</span>
      </button>
      <p>点一下小组件，即可回到监测页。</p>
    </div>
    <div className="panel rows">
      <NavRow label="添加到桌面" note="查看 iPhone 小组件添加步骤" icon={PlusIcon} onClick={help} />
      <NavRow label={stale ? "返回 App 重新采集" : "返回 App 查看读数"} icon={ArrowRightIcon} onClick={activate} />
    </div>
    <p className="section-note">小组件显示最近读到的详细数据。本页是交互演示，没有安装系统小组件。</p>
  </>;
}

function Analysis({ b }: { b: Battery }) {
  const p = b.hasDetails ? b.current : null;
  const stale = b.status === "stale" || b.status === "sync";
  const range = learnRange(b.records, stale ? null : p?.remaining ?? null);
  return <>
    <div className="panel feature-callout"><ActivityLogIcon /><div><strong>基于当前演示读数</strong><p>只解释已有数据和缺失项，结果在本地生成。</p></div></div>
    {!p || stale ? <Empty title="需要新的详细读数" note="请连接设备并重新采集。未验证字段或过期数据不用于分析。" /> : <>
      <div className="analysis-summary"><span className="eyebrow">电池健康度 · SOH</span><strong>{number(p.soh, 0)}<small>%</small></strong><p>来自回放样本 · {p.cycles} 次循环 · {clock(p.at)} 采集</p></div>
      <Section title="读数解读"><div className="panel insight">
        <p>最高与最低单体相差 <strong>{difference(p)} mV</strong>，分别为第 {p.cellMaxIndex} 串和第 {p.cellMinIndex} 串。</p>
        <p>样本中的温度范围为 <strong>{number(p.tempMin)}–{number(p.tempMax)} °C</strong>。真实温度保护范围需要按电池型号确认。</p>
        <p>{range ? `根据 ${range.count} 次有效骑行，当前剩余容量对应的演示续航约 ${number(range.km, 0)} 公里。` : "暂无足够骑行样本估算续航。"}</p>
      </div></Section>
    </>}
  </>;
}

function RideDetails({ ride }: { ride: Ride }) {
  return <>
    <div className="panel motion-panel"><div className="between"><span className="eyebrow">骑行结算</span><span className="status-pill ready">{ride.ending === "auto" ? "自动结束" : "手动结束"}</span></div>
      <strong className="time-number">{duration(ride.seconds)}</strong><p className="muted">{day(ride.start)} · {clock(ride.start)}–{clock(ride.end)}</p>
      <div className="metrics"><MetricCard label="里程" value={ride.distance == null ? "—" : number(ride.distance, 2)} unit="km" /><MetricCard label="平均时速" value={ride.avgSpeed == null ? "—" : number(ride.avgSpeed)} unit="km/h" /><MetricCard label="耗电" value={number(ride.ah, 2)} unit="Ah" /></div><RecoveryReadout ride={ride} /></div>
    <Section title="路线">{ride.route && ride.distance != null ? <RouteMap length={ride.distance} /> : <div className="panel"><Empty icon={SewingPinIcon} title="未记录轨迹" note={ride.distance == null ? "骑行时未允许定位，因此不估算里程或生成轨迹。" : "本次未开启轨迹记录，里程仍会保存。"} /></div>}</Section>
  </>;
}

function ChargeDetails({ charge: c }: { charge: Charge }) {
  return <div className="panel motion-panel"><div className="between"><span className="eyebrow">充电结算</span><span className="status-pill ready">已完成</span></div>
    <strong className="time-number">{number(c.ah, 2)}<small> Ah</small></strong><p className="muted">从识别到持续充电的起点累计</p>
    <div className="metrics"><MetricCard label="开始时间" value={clock(c.start)} /><MetricCard label="结束时间" value={clock(c.end)} /><MetricCard label="持续时长" value={duration(c.seconds)} /></div>
    <p className="section-note">{day(c.start)} · 本地回放充电记录</p>
  </div>;
}

const NUMBER_OPTIONS = {
  speedLimit: { label: "速度表刻度上限", unit: "km/h", min: 20, max: 180, step: 1 },
  stopPower: { label: "低于此功率视为停车", unit: "W", min: 0.1, max: 200, step: 0.1 },
  stopTime: { label: "保持低功率的时间", unit: "秒", min: 1, max: 600, step: 1 },
} as const;

function SetNumber({ field, b, close }: { field: keyof typeof NUMBER_OPTIONS; b: Battery; close: () => void }) {
  const option = NUMBER_OPTIONS[field];
  const [text, setText] = useState(String(b.settings[field]));
  const [error, setError] = useState("");
  function apply() {
    const value = Number(text);
    if (text.trim() === "" || !Number.isFinite(value) || value < option.min || value > option.max || (option.step === 1 && !Number.isInteger(value))) {
      setError(`请输入 ${option.min}–${option.max} ${option.unit}之间的${option.step === 1 ? "整数" : "数值"}。`);
      return;
    }
    b.change(field, field === "stopPower" ? Math.round(value * 10) / 10 : value);
    close();
  }
  return <div className="sheet-body">
    <label className="numeric-field">{option.label}<span><KeyboardInput aria-label={option.label} inputMode={option.step < 1 ? "decimal" : "numeric"} value={text} onChange={e => { setText(e.currentTarget.value); setError(""); }} />{option.unit}</span></label>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary" onClick={apply}>保存</button>
  </div>;
}

function downloadLog(content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "电池监测-脱敏日志.txt";
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SheetContent({ sheet, b, close, navigate }: { sheet: Sheet; b: Battery; close: () => void; navigate: (tab: Tab) => void }) {
  const act = (fn: () => void) => { close(); fn(); };
  if (sheet === "speedLimit" || sheet === "stopPower" || sheet === "stopTime") return <SetNumber key={sheet} field={sheet} b={b} close={close} />;
  if (sheet === "devices") return <div className="sheet-body">
    <p>这些设备用于演示绑定和换绑，不扫描真实蓝牙设备。</p>
    <div className="panel rows">{DEVICES.map(d => <NavRow key={d.id} label={d.id} note={d.label} icon={d.id === b.binding ? CheckIcon : Link2Icon}
      value={d.id === b.binding ? "当前" : "绑定"} onClick={() => act(() => { b.link(d.id); navigate("monitor"); })} />)}</div>
    {b.binding && <p>{b.manualPause ? "自动连接已暂停。点击监测页的「重新采集」恢复。" : !b.nearby ? "设备不在蓝牙范围内。回到范围后将按自动连接设置处理。" : b.status === "ready" ? "已连接，设备离开范围后会保留上次读数。" : (b.connectedOnce ? b.settings.reconnect : b.settings.autoConnect) ? "已绑定，等待连接。" : "自动连接已关闭，可在监测页手动采集。"}</p>}
    {(b.ride || b.charging) && <p>骑行或充电回放进行中，请先结束再换绑。</p>}
    {b.binding && <>
      {b.status !== "stale" && b.status !== "waiting" && <button className="secondary" onClick={() => act(b.disconnect)}>断开连接</button>}
      <button className="secondary danger" onClick={() => act(() => b.link(null))}>解除绑定</button>
    </>}
  </div>;
  if (sheet === "replay") return <div className="sheet-body">
    <p>所有设备数据都来自本地回放。这里可快速切换状态并查看界面变化。</p>
    <div className="panel rows">
      <NavRow label="模拟靠近设备" note="进入蓝牙范围，触发自动连接" onClick={() => act(() => b.setNearby(true))} />
      <NavRow label="只接收广播" note="只有电量和总电压，没有专业读数" onClick={() => act(b.broadcast)} />
      <NavRow label="模拟离开蓝牙范围" note="停止采集，保留上次有效数据" onClick={() => act(() => b.setNearby(false))} />
      <NavRow label="模拟设备回到范围内" note="断线后触发自动重连" onClick={() => act(() => b.setNearby(true))} />
      <NavRow label="回放低电量" note="可在告警页面查看新事件" onClick={() => act(b.showLow)} />
    </div>
  </div>;
  if (sheet === "alertReplay") return <div className="sheet-body">
    <p>选择一种情况，回放一帧对应的演示数据。关闭的告警不会写入事件记录。</p>
    <div className="panel rows">{ALERTS.map(item => <NavRow key={item.id} label={item.name} note={item.condition} onClick={() => act(() => b.showAlert(item.id))} />)}</div>
  </div>;
  if (sheet === "location") return <div className="sheet-body">
    <p>这是位置权限的模拟界面。允许后可回放速度与里程，开启轨迹设置时还会保存示例路线。</p>
    <button className="primary" onClick={() => act(() => b.locationTo("allowed"))}>允许演示定位</button>
    <button className="secondary" onClick={() => act(() => b.locationTo("denied"))}>不允许定位</button>
  </div>;
  if (sheet === "reset") return <div className="sheet-body"><p>恢复主题、骑行和告警等设置。设备绑定、历史骑行、充电和告警记录都会保留。</p><button className="primary danger-button" onClick={() => act(b.restore)}>确认恢复默认设置</button><button className="secondary" onClick={close}>取消</button></div>;
  if (sheet === "log") return <div className="sheet-body"><p>日志不含设备编号和位置。预览后可自行保存，不会自动发送。</p><pre className="log-preview">{b.exportLog()}</pre><button className="primary" onClick={() => downloadLog(b.exportLog())}><DownloadIcon /> 导出脱敏日志</button></div>;
  if (sheet === "widgetHelp") return <div className="sheet-body"><ol><li>安装原生版本后，在 iPhone 桌面长按空白处。</li><li>选择添加小组件，找到「电池监测」，选择小号。</li><li>点小组件打开 App，靠近已绑定电池重新采集。</li></ol><button className="primary" onClick={close}>知道了</button></div>;
  return <div className="sheet-body"><p>绑定演示电池后，设备进入范围时会按设置自动连接，也可以手动重新采集。用专业视图查看详细数据，用桌面小组件查看最近一次读数。</p><p>开机恢复、锁屏后台采集，以及 64 V／72 V／76 V 机型需要分别在真机上验证。本原型不修改电池参数。</p><button className="primary" onClick={close}>知道了</button></div>;
}

const ROUTE_TITLES: Record<Route["type"], string> = { trend: "历史趋势", big: "骑行大屏", widget: "桌面小组件", analysis: "电池分析", rideDetail: "骑行详情", chargeDetail: "充电详情" };
const TAB_TITLES: Record<Tab, string> = { monitor: "电池监测", ride: "骑行", charge: "充电", alerts: "告警", settings: "设置" };

export default function Prototype() {
  const b = useBattery();
  const [tab, setTab] = useState<Tab>("monitor");
  const [route, setRoute] = useState<Route | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [liveSheet, setLiveSheet] = useState<Sheet>("devices");
  const keyboard = useKeyboard();

  function navigate(next: Tab) { keyboard.hide(); setTab(next); setRoute(null); }
  function go(next: Route) { keyboard.hide(); setRoute(next); }
  function back() { keyboard.hide(); setRoute(null); }
  function open(next: Sheet) { keyboard.hide(); setLiveSheet(next); setSheet(next); }
  function close() { keyboard.hide(); setSheet(null); }

  const heading = route ? ROUTE_TITLES[route.type] : TAB_TITLES[tab];
  const active = route?.type ?? tab;
  let page: ReactNode;
  if (route?.type === "trend") page = <Trend points={b.points} initial={route.metric} />;
  else if (route?.type === "big") page = <RideBig b={b} close={back} />;
  else if (route?.type === "widget") page = <WidgetPage b={b} activate={() => { navigate("monitor"); if (b.binding) b.sync(); else open("devices"); }} help={() => open("widgetHelp")} />;
  else if (route?.type === "analysis") page = <Analysis b={b} />;
  else if (route?.type === "rideDetail") page = <RideDetails ride={route.ride} />;
  else if (route?.type === "chargeDetail") page = <ChargeDetails charge={route.charge} />;
  else if (tab === "ride") page = <RidePage b={b} go={go} open={open} goSettings={() => navigate("settings")} />;
  else if (tab === "charge") page = <ChargePage b={b} go={go} />;
  else if (tab === "alerts") page = <AlertsPage b={b} open={open} />;
  else if (tab === "settings") page = <SettingsPage b={b} go={go} open={open} />;
  else page = <Monitor b={b} go={go} open={open} />;

  return <div className="battery-shell" data-theme={b.settings.theme} data-page={active}>
    <header className={`app-header ${route ? "sub-header" : ""}`}>
      <div className="app-heading">
        {route && <button className="back" onClick={back} aria-label="返回"><ArrowLeftIcon /></button>}
        <div>{!route && <div className="app-kicker">个人电池仪表</div>}<h1>{heading}</h1></div>
      </div>
      {!route && <button className="demo-button" onClick={() => open("replay")}><i />演示</button>}
    </header>
    <MobileScroll key={active} className="battery-scroll"><main className="battery-content" aria-label={heading}>{page}</main></MobileScroll>
    {(!route || route.type !== "big") && <nav className="tabbar" aria-label="主导航">
      {TABS.map(({ id, title, icon: Image }) => <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => navigate(id)}><Image /><span>{title}</span></button>)}
    </nav>}
    {b.banner && <div className="toast" role="status">{b.banner}</div>}
    <BottomSheet open={sheet !== null} onOpenChange={v => { if (!v) close(); }} title={TOOLS[liveSheet]} description="个人电池监测 · 本地演示" snap={liveSheet === "log" || liveSheet === "alertReplay" ? .73 : .63}>
      <div className="battery-sheet" data-theme={b.settings.theme}><SheetContent key={liveSheet} sheet={liveSheet} b={b} close={close} navigate={navigate} /></div>
    </BottomSheet>
  </div>;
}
