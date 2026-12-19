import type { Pronunciation } from "./types";

const small = 'zero um dois três quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove'.split(' ');
const tens = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const hundreds = 'zero cento duzentos trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos'.split(' ');
const months = 'janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');

function cardinal(n: number): string {
    if (n < 20) return small[n];
    if (n === 100) return 'cem';
    if (n < 1000) {
        const scale = n < 100 ? 10 : 100;
        const prefix = (scale === 10 ? tens : hundreds)[Math.floor(n / scale)];
        return n % scale ? `${prefix} e ${cardinal(n % scale)}` : prefix;
    }
    const scale = n >= 1e9 ? 1e9 : n >= 1e6 ? 1e6 : 1000;
    const count = Math.floor(n / scale);
    const rest = n % scale;
    let prefix: string;
    if (scale === 1000) prefix = count === 1 ? 'mil' : `${cardinal(count)} mil`;
    else if (count === 1) prefix = scale === 1e6 ? 'um milhão' : 'um bilhão';
    else prefix = `${cardinal(count)} ${scale === 1e6 ? 'milhões' : 'bilhões'}`;
    if (!rest) return prefix;
    const join = rest < 100 || (rest < 1000 && rest % 100 === 0) ? ' e ' : ' ';
    return prefix + join + cardinal(rest);
}

const letters = 'a bê cê dê é efe gê agá i jota cá ele eme ene ó pê quê erre esse tê u vê dáblio xis ípsilon zê'.split(' ');
const terms = new Map([
    ['Speaker', 'espíquer'], ['HolosTTS', 'Holos tê tê esse'], ['OpenChamber', 'Ôupen Tchêimber'],
    ['OpenCode', 'Ôupen Côud'], ['OpenAI', 'Ôupen ei ai'], ['ONNX', 'ônix'], ['Piper', 'Páiper'],
    ['Parakeet', 'Paraquít'], ['GitHub', 'Guit Râb'], ['iOS', 'ai ó esse'], ['Android', 'Android'],
    ['macOS', 'Mac ó esse'], ['RAM', 'ram'], ['JSON', 'djêisson'],
]);
const units = new Map([['ms', 'milissegundo'], ['GB', 'gigabyte'], ['MB', 'megabyte'], ['s', 'segundo'], ['min', 'minuto']]);

export const pt: Pronunciation = {
    number: digits => cardinal(Number(digits)),
    date: (year, month, day) => `${day === 1 ? 'primeiro' : cardinal(day)} de ${months[month - 1]} de ${cardinal(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits) {
        if (suffix === '%') return 'por cento';
        if (suffix === 'Hz') return 'hertz';
        const noun = units.get(suffix);
        return noun && Number(digits) >= 2 ? noun + 's' : noun;
    },
    decimal: 'vírgula', point: 'ponto', minus: 'menos',
};
