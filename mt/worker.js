// Runs the Bergamot translation engine (the one in Firefox) off the main thread.
var Module = {};
let service, model;
const NAMES = {
  int8_prepare_a: 'int8PrepareAFallback', int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback', int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};
const CONFIG = `beam-size: 1
normalize: 1.0
word-penalty: 0
cpu-threads: 0
gemm-precision: int8shiftAlphaAll
skip-cost: true
alignment: soft
quiet: true
quiet-translation: true
max-length-break: 128
mini-batch-words: 1024
workspace: 64
max-length-factor: 2.0
`;
function memory(buf, align) {
  const m = new Module.AlignedMemory(buf.byteLength, align);
  m.getByteArrayView().set(new Int8Array(buf)); return m;
}
async function init({ engine, model: weights, vocab }) {
  await new Promise((ok, no) => {
    Module.instantiateWasm = (info, accept) => {
      const gemm = Object.fromEntries(Object.entries(NAMES).map(([k, f]) => [k, (...a) => Module.asm[f](...a)]));
      WebAssembly.instantiate(engine, { ...info, wasm_gemm: gemm }).then(r => accept(r.instance)).catch(no);
      return {};
    };
    Module.onRuntimeInitialized = ok; Module.onAbort = no;
    importScripts('bergamot.js');
  });
  const vocabs = new Module.AlignedMemoryList(); vocabs.push_back(memory(vocab, 64));
  service = new Module.BlockingService({ cacheSize: 0 });
  model = new Module.TranslationModel(CONFIG, memory(weights, 256), null, vocabs, null);
}
// html: the text carries <b> around some words; the engine puts it around their translation.
function translate(text, html) {
  const input = new Module.VectorString(), options = new Module.VectorResponseOptions();
  input.push_back(text); options.push_back({ alignment: false, html: !!html, qualityScores: false });
  const out = service.translate(model, input, options), s = out.get(0).getTranslatedText();
  input.delete(); options.delete(); out.delete(); return s;
}
onmessage = async ({ data: { id, init: files, text, html } }) => {
  try { postMessage({ id, result: files ? await init(files) : translate(text, html) }); }
  catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
