/** Machine-parseable chart specification emitted by the tutor as ```chart JSON. */
export type ChartKind = "line" | "bar" | "area" | "pie" | "scatter";

export interface ChartSeries {
  key: string;
  name: string;
  color?: string;
}

export type ChartPoint = Record<string, string | number | undefined>;

export interface ChartSpec {
  type: ChartKind;
  title: string;
  description?: string;
  xLabel?: string;
  yLabel?: string;
  data: ChartPoint[];
  series?: ChartSeries[];
  /** Where the numbers came from. "user" is only allowed when real data exists. */
  dataSource?: "user" | "illustrative" | "computed";
  note?: string;
}
