export const labCache = 'human-to-god-smol-135-int8-v1'
export const modelRoot = 'https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct/resolve/12fd25f77366fa6b3b4b768ec3050bf629380bac/'
export const files = {
  vocab: { path: 'tokenizer.json', size: 2104556, sha: '9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c' },
  config: { path: 'tokenizer_config.json', size: 3764, sha: '4ec77d44f62efeb38d7e044a1db318f6a939438425312dfa333b8382dbad98df' },
  wasm: { path: 'ort-wasm-simd-threaded.wasm', size: 14848852, sha: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d' },
  weights: { path: 'onnx/model_int8.onnx', size: 137147867, sha: 'a7c33f9ef85d06734cc9d1f943f7e2ba57c77e769df727f4d3e217d9f672b0cc' },
} as const
export const downloadSize = Object.values(files).reduce((total, file) => total + file.size, 0)
export type Part = keyof typeof files
