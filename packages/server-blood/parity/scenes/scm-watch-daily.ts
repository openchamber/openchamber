// Waiting on a pull request needs a server that runs its own OpenCode, so the daily check gives these a stand of
// their own. Each change takes the 34 seconds until the next read, so only the ones that differ most are here.
import watch from './scm-watch.ts';

export default watch.filter((scene) => /: (asked twice.*|merged|checks failed|a comment|already merged|bad addresses|signed out|no such pull request|left the queue|GitLab, (checks failed|already merged))$/.test(scene.name));
