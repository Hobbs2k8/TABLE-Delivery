// Small text helpers shared by the logic and the UI.

/** plural(3, 'bag') -> "3 bags"; plural(1, 'address', 'addresses') -> "1 address". */
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** 1159 -> "1,159" */
export const num = (n) => Number(n ?? 0).toLocaleString('en-US');
