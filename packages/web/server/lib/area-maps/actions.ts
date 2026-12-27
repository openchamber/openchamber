import { MAP_TARGET } from './contracts.js';

export const mapActions = [
  { action: 'map.write', title: 'Write an area map', description: 'Lead, ownWork session or squad worker. area and map:{title,files:[{path,what}],rules?:[{text,source}],run?,traps?}. A map spares the next worker the search: the files of one area with a line on what each does, rules quoted word for word with their source, how to run and check, traps. Send the whole map, or only the parts that change: files merge by path ({path,remove:true} drops one), every other part is replaced. This folds in the corrections of earlier workers. map:{checked:"<checkId of map.read>"} says that you compared every line with the code. Only for an agent that did not write the map; send your fixes in the same call' },
  { action: 'map.read', title: 'Read an area map', description: 'area. The whole map with corrections and whether its files changed since and who checked it. checkId is for map.write after you compared the map with the code' },
  { action: 'map.list', title: 'List area maps', description: 'Area maps of this project and which of them changed since they were written or were never checked' },
];

export const AREA_PARAMETER_PROPERTIES = {
  area: { type: ['string', 'array'], items: { type: 'string' }, description: 'map.write, map.read: the area id, such as chat-input. session.create with ownWork: the area map the session starts with, or up to 3. Its text joins the prompt' },
  map: { type: 'object', additionalProperties: true, description: `map.write: near ${MAP_TARGET} characters in all. files paths are from the repository root. commit:"HEAD" confirms that the map fits the current files. replace:true starts the map over. checked: the checkId of map.read, from an agent that did not write the map, after it compared every line with the code` },
};

export const LEARNED_PARAMETER = {
  type: 'object',
  properties: {
    area: { type: 'string' },
    missing: { type: 'array', items: { type: 'string' } },
    wrong: { type: 'array', items: { type: 'string' } },
  },
  additionalProperties: false,
  description: 'Final report, when your prompt came with an area map: what the map lacked or had wrong, one short line each. area only when you got several maps',
};
