import watch from './scm-watch.ts';

export default watch.filter((scene) => /: (asked twice.*|merged|checks failed|a comment|already merged|bad addresses|signed out|no such pull request|left the queue|GitLab, (checks failed|already merged))$/.test(scene.name));
