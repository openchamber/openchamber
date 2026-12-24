export const sameJson = <T,>(one: T, other: T) => Object.is(one, other) || JSON.stringify(one) === JSON.stringify(other);
