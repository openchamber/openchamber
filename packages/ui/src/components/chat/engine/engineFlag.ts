const FLAG_KEY = 'openchamber.transcriptEngine';

const readFlag = (): boolean => {
    try {
        return window.localStorage.getItem(FLAG_KEY) === '1';
    } catch {
        return false;
    }
};

export const transcriptEngineEnabled: boolean = readFlag();
