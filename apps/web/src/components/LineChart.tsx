import * as echarts from 'echarts';
import { useEffect, useRef } from 'react';

interface Props {
  points: [number, number][];
  color: string;
  unit: string;
  decimals: number;
}

export function LineChart({ points, color, unit, decimals }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current);
    chart.current = c;
    const onResize = () => c.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(
      {
        backgroundColor: 'transparent',
        animationDuration: 300,
        grid: { left: 52, right: 16, top: 24, bottom: 30 },
        tooltip: {
          trigger: 'axis',
          backgroundColor: '#1B2130',
          borderColor: '#252B38',
          textStyle: { color: '#fff', fontSize: 12 },
          formatter: (params: unknown) => {
            const arr = params as { value: [number, number] }[];
            if (!Array.isArray(arr) || !arr.length) return '';
            const [ts, v] = arr[0].value;
            const date = new Date(ts).toLocaleString('bg-BG', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit'
            });
            return `${date}<br/><b>${Number(v).toFixed(decimals)} ${unit}</b>`;
          }
        },
        xAxis: {
          type: 'time',
          axisLine: { lineStyle: { color: 'rgba(138,147,163,0.35)' } },
          axisLabel: { color: '#8A93A3', fontSize: 10 },
          splitLine: { show: false }
        },
        yAxis: {
          type: 'value',
          scale: true,
          axisLabel: { color: '#8A93A3', fontSize: 10 },
          splitLine: { lineStyle: { color: 'rgba(138,147,163,0.18)' } }
        },
        series: [
          {
            type: 'line',
            smooth: true,
            showSymbol: false,
            data: points,
            lineStyle: { width: 2.5, color },
            itemStyle: { color },
            areaStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: hexAlpha(color, 0.35) },
                { offset: 1, color: hexAlpha(color, 0) }
              ])
            }
          }
        ]
      },
      true
    );
  }, [points, color, unit, decimals]);

  return <div ref={el} className="h-[340px] w-full" />;
}

function hexAlpha(hex: string, alpha: number): string {
  const a = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0');
  return hex + a;
}
