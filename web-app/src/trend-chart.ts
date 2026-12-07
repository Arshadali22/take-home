import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, input, signal } from '@angular/core';
import type { TrendPoint } from '../../backend-app/src/usage/dto/responses';
import { formatDate, formatPercent } from './presentation';

const DAY_MS = 86_400_000;
const axisPercent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 3 });

@Component({
  selector: 'app-trend-chart',
  host: { class: 'd-block' },
  template: `
    @if (model(); as chart) {
      <svg [attr.viewBox]="chart.viewBox" role="img" aria-labelledby="chart-title chart-description">
        <title id="chart-title">Daily request error rate</title>
        <desc id="chart-description">Observed error rate by date. Peak {{ chart.peak }}. Days with no rate break the line.</desc>
        <svg:text [attr.x]="chart.left" y="13">Error rate</svg:text>
        @for (tick of chart.rateTicks; track $index) {
          <line [attr.x1]="chart.left" [attr.x2]="chart.right" [attr.y1]="tick.y" [attr.y2]="tick.y" class="chart-grid" />
          <svg:text [attr.x]="chart.left - 7" [attr.y]="tick.y + 4" text-anchor="end">{{ tick.label }}</svg:text>
        }
        @for (tick of chart.dateTicks; track $index) {
          <svg:text [attr.x]="tick.x" [attr.y]="chart.height - 8" [attr.text-anchor]="tick.anchor">{{ tick.label }}</svg:text>
        }
        <path [attr.d]="chart.path" class="chart-series" />
        @for (point of chart.points; track point.date) {
          <circle [attr.cx]="point.x" [attr.cy]="point.y" r="3" class="chart-point"><title>{{ point.label }}</title></circle>
        }
      </svg>
    }
  `,
})
export class TrendChart {
  readonly trend = input.required<TrendPoint[]>();
  private readonly width = signal(0);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const observer = new ResizeObserver(() => this.width.set(host.clientWidth));
    afterNextRender(() => {
      this.width.set(host.clientWidth);
      observer.observe(host);
    });
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }

  readonly model = computed(() => {
    const width = this.width();
    const trend = this.trend();
    if (!width || !trend.length) return null;
    const narrow = width < 500;
    const height = narrow ? 195 : 250;
    const left = narrow ? 53 : 66;
    const right = width - 12;
    const top = 23;
    const bottom = height - 30;
    const first = Date.parse(trend[0].date);
    const last = Date.parse(trend[trend.length - 1].date);
    const peak = trend.reduce((max, point) => Math.max(max, point.errorRate ?? 0), 0);
    const roughStep = Math.max(0.0001, peak * 1.08) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(roughStep));
    const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= roughStep) ?? 10) * magnitude;
    const x = (time: number) => first === last ? (left + right) / 2 : left + (time - first) * (right - left) / (last - first);
    const y = (rate: number) => bottom - rate * (bottom - top) / (4 * step);
    const rateTicks = Array.from({ length: 5 }, (_, tick) => ({ y: y(step * tick), label: axisPercent.format(step * tick) }));
    const span = Math.round((last - first) / DAY_MS);
    const ticks = Math.min(narrow ? 3 : 6, span);
    const dateTicks = Array.from({ length: ticks + 1 }, (_, tick) => {
      const time = first + (ticks ? Math.round(span * tick / ticks) * DAY_MS : 0);
      const anchor = !ticks ? 'middle' : tick === ticks ? 'end' : tick === 0 ? 'start' : 'middle';
      return { x: x(time), label: formatDate(time), anchor };
    });

    const path: string[] = [];
    const points = [];
    let connected = false;
    for (const point of trend) {
      if (point.errorRate === null) {
        connected = false;
        continue;
      }
      const cx = x(Date.parse(point.date));
      const cy = y(point.errorRate);
      path.push(`${connected ? 'L' : 'M'} ${cx} ${cy}`);
      connected = true;
      points.push({ date: point.date, x: cx, y: cy, label: `${point.date}: ${formatPercent(point.errorRate)} (${point.observedServiceDays}/${point.expectedServiceDays} services)` });
    }
    return { viewBox: `0 0 ${width} ${height}`, peak: formatPercent(peak), height, left, right, rateTicks, dateTicks, path: path.join(' '), points };
  });
}
