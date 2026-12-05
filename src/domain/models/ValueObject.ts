export interface ValueObjectPropertyPreset {
  name: string;
  type: string;
  valueDomain?: string;
  constraint?: string;
}

export interface ValueObjectPreset {
  name: string;
  properties: ValueObjectPropertyPreset[];
}
