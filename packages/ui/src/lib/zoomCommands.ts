export type ZoomCommand = 'zoom-in' | 'zoom-out' | 'zoom-reset';

type ZoomOwner = { run: (command: ZoomCommand) => void };

const owners: ZoomOwner[] = [];

export const claimZoomCommands = (run: (command: ZoomCommand) => void): (() => void) => {
    const owner = { run };
    owners.push(owner);
    return () => {
        const index = owners.indexOf(owner);
        if (index >= 0) owners.splice(index, 1);
    };
};

export const routeZoomCommand = (command: ZoomCommand): boolean => {
    const owner = owners.at(-1);
    if (!owner) return false;
    owner.run(command);
    return true;
};
