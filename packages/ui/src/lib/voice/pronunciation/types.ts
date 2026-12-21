export interface Pronunciation {
    number: (digits: string, unit?: string) => string;
    date: (year: number, month: number, day: number) => string;
    term: (label: string) => string | undefined;
    unit: (suffix: string, digits: string, fraction?: string) => string | undefined;
    decimal: string;
    point: string;
    minus: string;
}
