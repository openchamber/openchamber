export declare function createHubProjects<Project>({ readPaths, readProjects, onChange, now }: {
    readPaths: () => Promise<string[]>;
    readProjects: () => Promise<Project[]>;
    onChange: () => Promise<void>;
    now?: () => number;
}): {
    read: () => Promise<Project[]>;
    projectsSaved: () => Promise<void>;
};
