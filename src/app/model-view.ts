/** Model suggestions for the management panel: every live provider and the models it advertises. */
import type { Context } from '@deepseek-ai/cordis'

export interface ModelView {
  groups: { id: string; name: string; models: { id: string; name: string }[] }[]
  failures: { provider: string; error: string }[]
}

/** Reads the live LLM catalog; a provider whose catalog read fails is reported beside the others instead of hiding them. */
export async function modelView(ctx: Context): Promise<ModelView> {
  const groups: ModelView['groups'] = [], failures: ModelView['failures'] = []
  for (const provider of ctx.llm.listProviders()) {
    try {
      const models = await ctx.llm.listModels(provider.id)
      groups.push({ id: provider.id, name: provider.name, models: models.map(model => ({ id: model.id, name: model.name })) })
    } catch (error) {
      failures.push({ provider: provider.id, error: error instanceof Error ? error.message : String(error) })
    }
  }
  return { groups, failures }
}
