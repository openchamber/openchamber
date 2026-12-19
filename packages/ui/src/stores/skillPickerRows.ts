import { filterAvailableSkills } from './skillSwitch';
import {
  selectAvailableSkillsForDirectory,
  selectSkillsCatalogCompleteForDirectory,
  selectSkillsLoadedForDirectory,
  type DiscoveredSkill,
  useSkillsStore,
} from './useSkillsStore';

type SkillsState = ReturnType<typeof useSkillsStore.getState>;
interface SeenSkillLists {
  lists: SkillsState['skillsByDirectory'];
  userSkills: DiscoveredSkill[];
}

const NO_SKILLS: DiscoveredSkill[] = [];
let seen: SeenSkillLists = { lists: {}, userSkills: NO_SKILLS };

useSkillsStore.subscribe((state) => {
  if (Object.keys(state.skillsByDirectory).length === 0) seen = { lists: state.skillsByDirectory, userSkills: NO_SKILLS };
});

const isSharedByEveryFolder = (skill: DiscoveredSkill) => (
  skill.scope === 'user' && !(skill.path === '<built-in>' && skill.name.includes(':'))
);

const selectKnownUserSkills = (state: SkillsState): DiscoveredSkill[] => {
  if (seen.lists === state.skillsByDirectory) return seen.userSkills;
  let userSkills = seen.userSkills;
  for (const directory of Object.keys(state.skillsByDirectory)) {
    const skills = state.skillsByDirectory[directory];
    if (skills === seen.lists[directory]) continue;
    const shared = filterAvailableSkills(skills, state.policiesByDirectory[directory] ?? null).filter(isSharedByEveryFolder);
    if (shared.length > 0) userSkills = shared;
  }
  seen = { lists: state.skillsByDirectory, userSkills };
  return userSkills;
};

export const selectSkillsForPicker = (state: SkillsState, directory: string | null | undefined): DiscoveredSkill[] => {
  const known = selectKnownUserSkills(state);
  const own = selectAvailableSkillsForDirectory(state, directory);
  const answered = selectSkillsLoadedForDirectory(state, directory)
    && (own.length > 0 || selectSkillsCatalogCompleteForDirectory(state, directory));
  return answered ? own : known;
};
