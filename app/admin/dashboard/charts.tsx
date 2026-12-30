"use client";

import { useId } from "react";
import { Bar, BarChart, CartesianGrid, Rectangle, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis, type BarShapeProps } from "recharts";
import type { AdminDay } from "../../../lib/server/admin-data";
import { dateRanges, displayValue, isPartial, metrics, shortDate, tokenSeries } from "./metrics";
import s from "./dashboard.module.css";

const compact = new Intl.NumberFormat("pl-PL", { notation: "compact", maximumSignificantDigits: 3 });
const axisLabel = { fill: "var(--muted)", fontSize: "var(--text-caption)" };

export default function Charts({ days }: { days: AdminDay[] }) {
  const id = useId();
  const monthly = days.length === 30;
  const ticks = monthly ? [0, 6, 12, 17, 23, 29].map(i => days[i].date) : undefined;
  return <section aria-label="Wykresy dzienne" className={s.charts}>
    {metrics.map(({ key, title }) => {
      const cost = key === "cost";
      const label = cost ? "Koszt tokenów w USD · szacunek" : title;
      const unknown = days.filter(day => day[key] === null);
      const partial = days.filter(day => isPartial(day, key));
      const gapId = id + key + "-gap";
      const series = key === "tokens" ? tokenSeries : [{ key, title, fill: "var(--bar)" }];
      const partialId = (name: string) => id + name + "-partial";
      return <article className={s.chart} key={key}>
        <div className={s.chartTitle}>
          <h2>{label}</h2>
          {key === "tokens" && <div className={s.series}>{tokenSeries.map(item =>
            <span key={item.key} data-series={item.key}>{item.title}</span>)}</div>}
        </div>
        <div className={s.graph}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 360, height: 190 }}>
            <BarChart data={days} title={label} margin={{ left: 7, top: 8, right: monthly ? 16 : 3, bottom: 0 }}>
              <defs>
                <pattern id={gapId} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="1" height="8" fill="var(--muted)" />
                </pattern>
                {key === "tokens" && <pattern id={id + "-output"} width="6" height="6" patternUnits="userSpaceOnUse">
                  <rect width="6" height="6" fill="var(--output-bar)" />
                  <circle cx="3" cy="3" r="1" fill="var(--surface)" />
                </pattern>}
                {series.map(item => <pattern key={item.key} id={partialId(item.key)} width="8" height="8"
                  patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="8" height="8" fill={item.fill} />
                  <rect width="1.5" height="8" fill="var(--surface)" />
                  {item.key === "outputTokens" && <circle cx="5" cy="4" r="1" fill="var(--surface)" />}
                </pattern>)}
              </defs>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 4" />
              {unknown.map(day => <ReferenceArea key={day.date} x1={day.date} x2={day.date}
                fill={"url(#" + gapId + ")"} fillOpacity={1} stroke="none" pointerEvents="none" />)}
              <XAxis dataKey="date" tickFormatter={shortDate} interval="preserveStartEnd" minTickGap={8} ticks={ticks} tickLine={false}
                tickMargin={9} axisLine={{ stroke: "var(--line)" }} tick={axisLabel} />
              <YAxis allowDecimals={cost} axisLine={false} tickLine={false} width="auto"
                tickFormatter={n => compact.format(n)} tick={axisLabel} />
              <Tooltip cursor={{ fill: "var(--surface-soft)" }} isAnimationActive={false} filterNull={false}
                content={({ active, label: date }) => {
                  const day = days.find(d => d.date === date);
                  if (!active || !day) return null;
                  return <div role="status" className={s.tooltip}>
                    <small>{shortDate(day.date)} · {title}</small>
                    <strong>{displayValue(day[key], cost)}</strong>
                    {key === "tokens" && day.tokens !== null && <dl className={s.split}>
                      {tokenSeries.map(item => <div key={item.key}>
                        <dt data-series={item.key}>{item.title}</dt><dd>{displayValue(day[item.key], false)}</dd>
                      </div>)}
                    </dl>}
                    {cost && day.missing > 0 && <small>Bez wyceny · {day.missing} z {day.calls}</small>}
                    {isPartial(day, key) && <span className={s.badge}>niepełne dane</span>}
                  </div>;
                }} />
              {series.map(item => <Bar key={item.key} dataKey={item.key} name={item.title}
                stackId={key === "tokens" ? "tokens" : undefined} isAnimationActive={false} maxBarSize={42}
                fill={item.fill} activeBar={false}
                shape={({ x, y, width, height, originalDataIndex }: BarShapeProps) => {
                  const day = days[originalDataIndex];
                  const rounded = item.key !== "inputTokens" || !day.outputTokens;
                  const fill = item.key === "outputTokens" ? "url(#" + id + "-output)" : item.fill;
                  return <Rectangle x={x} y={y} width={width} height={height} radius={rounded ? [5,5,0,0] : 0}
                    fill={isPartial(day, key) ? "url(#" + partialId(item.key) + ")" : fill} />;
                }} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
        {unknown.length > 0 && <div className={s.legend}>
          <span>brak danych</span> {dateRanges(unknown)}
        </div>}
        {partial.length > 0 && <div className={s.legend} data-partial>
          <span>niepełne dane</span> {dateRanges(partial)}
        </div>}
      </article>;
    })}
  </section>;
}
