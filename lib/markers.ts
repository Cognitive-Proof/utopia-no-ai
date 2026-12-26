// Signs, in an image's own metadata, that AI made or edited it.
export const AI_SOURCE = /digitalsourcetype\/(trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia)/i
/** Names that generators write into their files. */
const GENERATORS = /stable[ -]?diffusion|midjourney|dall[·\-. ]?e\b|comfyui|adobe firefly|novelai|invokeai|automatic1111|made with google ai|black forest labs|leonardo\.ai|ideogram/i
/** The settings that Stable Diffusion front ends and ComfyUI save. */
const SETTINGS = /\bSteps: \d+[\s\S]{0,400}\bSampler: |"class_type"\s*:\s*"/

/** What in this text says AI was used, or undefined. */
export function aiMarker(text: string): string | undefined {
  if (AI_SOURCE.test(text)) return 'it is labelled as made or edited with a trained AI model'
  const name = GENERATORS.exec(text)?.[0]
  if (name) return `it mentions “${name}”`
  if (SETTINGS.test(text)) return 'it holds the settings of an AI image generator'
  return undefined
}
