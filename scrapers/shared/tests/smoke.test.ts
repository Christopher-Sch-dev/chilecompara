// rol: verifica que el runner de tests ejecuta de verdad
import { describe, it, expect } from 'vitest';
import { sumar } from '../src/smoke';

describe('smoke', () => {
  it('suma', () => { expect(sumar(2, 3)).toBe(5); });
});
