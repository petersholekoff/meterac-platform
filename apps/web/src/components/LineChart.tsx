import * as echarts from 'echarts/core';
import { LineChart as EChartsLine } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsType } from 'echarts/core';
import { useEffect, useRef, useState } from 'react';

echarts.use([EChartsLine, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

export interface ChartSeries {
  name: string;
  color: string;
  points: [number, number][];
  dashed?: boolean;
}

// По-тъмни варианти на линиите за светлата тема (четим контраст върху светъл фон).
const LIGHT_LINE_COLORS: Record<string, string> = {
  '#FF8A65': '#C2410C',
  '#FACC15': '#A16207',
  '#C084FC': '#6D28D9',
  '#38BDF8': '#0369A1',
  '#34D399': '#047857',
  '#A3E635': '#4D7C0F',
  '#94A3B8': '#64748B',
  '#D946EF': '#A21CAF',
  '#8B5CF6': '#6D28D9',
  '#FB923C': '#C2410C'
};

interface Props {
  series: ChartSeries[];
  unit: string;
  decimals: number;
  showLegend?: boolean;
  locale?: string;
}

export function LineChart({ series, unit, decimals, showLegend = false, locale = 'bg-BG' }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsType | null>(null);
  const [themeTick, setThemeTick] = useState(0);

  // Смяната на темата (клас .light на <html>) променя CSS променливите —
  // пречертаваме оста и tooltip-а с новите цветове.
  useEffect(() => {
    const obs = new MutationObserver(() => setThemeTick((v) => v + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current);
    chart.current = c;
    const onResize = () => c.resize();
    window.addEventListener('resize', onResize);
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onResize);
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const styles = getComputedStyle(document.documentElement);
    const v = (name: string, fallback: string) => {
      const raw = styles.getPropertyValue(name).trim();
      return raw ? `rgb(${raw.replace(/\s+/g, ' ')})` : fallback;
    };
    const textMuted = v('--c-muted', '#8A93A3');
    const gridLine = 'rgba(138,147,163,0.18)';
    const axisLine = 'rgba(138,147,163,0.35)';
    const tooltipBg = v('--c-card', '#1B2130');
    const tooltipBorder = v('--c-line', '#252B38');
    const tooltipText = v('--c-ink', '#ffffff');
    const isLight = document.documentElement.classList.contains('light');
    const lineColor = (color: string) =>
      isLight ? (LIGHT_LINE_COLORS[color.toUpperCase()] ?? color) : color;

    chart.current?.setOption(
      {
        backgroundColor: 'transparent',
        animationDuration: 300,
        legend: showLegend
          ? {
              top: 0,
              textStyle: { color: textMuted, fontSize: 11 },
              itemWidth: 14,
              itemHeight: 8
            }
          : undefined,
        grid: { left: 52, right: 16, top: showLegend ? 34 : 24, bottom: 30 },
        tooltip: {
          trigger: 'axis',
          backgroundColor: tooltipBg,
          borderColor: tooltipBorder,
          textStyle: { color: tooltipText, fontSize: 12 },
          formatter: (params: unknown) => {
            const arr = params as {
              seriesName: string;
              value: [number, number];
              axisValue?: number | string;
            }[];
            if (!Array.isArray(arr) || !arr.length) return '';
            // При няколко серии с различно подравняване на точките (напр. медиана на
            // мрежата) взимаме времето на оста, а не на първата серия.
            const axisTs = Number(arr[0].axisValue);
            const ts = Number.isFinite(axisTs) ? axisTs : arr[0].value[0];
            const date = new Date(ts).toLocaleString(locale, {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit'
            });
            const lines = arr.map(
              (p) => `${p.seriesName}: <b>${Number(p.value[1]).toFixed(decimals)} ${unit}</b>`
            );
            return `${date}<br/>${lines.join('<br/>')}`;
          }
        },
        xAxis: {
          type: 'time',
          axisLine: { lineStyle: { color: axisLine } },
          axisLabel: { color: textMuted, fontSize: 10 },
          splitLine: { show: false }
        },
        yAxis: {
          type: 'value',
          scale: true,
          axisLabel: { color: textMuted, fontSize: 10 },
          splitLine: { lineStyle: { color: gridLine } }
        },
        series: series.map((s) => ({
          name: s.name,
          type: 'line',
          smooth: true,
          showSymbol: false,
          data: s.points,
          lineStyle: {
            width: s.dashed ? 1.8 : 2.5,
            color: lineColor(s.color),
            type: s.dashed ? 'dashed' : 'solid'
          },
          itemStyle: { color: lineColor(s.color) },
          areaStyle:
            series.length === 1 && !s.dashed
              ? {
                  color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                    { offset: 0, color: hexAlpha(lineColor(s.color), 0.35) },
                    { offset: 1, color: hexAlpha(lineColor(s.color), 0) }
                  ])
                }
              : undefined
        }))
      },
      true
    );
  }, [series, unit, decimals, showLegend, locale, themeTick]);

  return (
    <div
      ref={el}
      role="img"
      aria-label={series.map((s) => s.name).join(', ')}
      className="h-[340px] w-full"
    />
  );
}

function hexAlpha(hex: string, alpha: number): string {
  const a = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0');
  return hex + a;
}
