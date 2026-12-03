/** Old archives carry an immutable individual identifier but no recorded sex. Do not consume a random draw on load. */
export function humanSex(human: { id: string; sex?: 'male' | 'female' }): 'male' | 'female' {
  if (human.sex) return human.sex
  let parity = 0
  for (const char of human.id) parity = (Math.imul(parity, 31) + char.charCodeAt(0)) >>> 0
  const serial = /^human-(\d+)$/.exec(human.id)
  return (serial ? Number(serial[1]) : parity) % 2 ? 'male' : 'female'
}
