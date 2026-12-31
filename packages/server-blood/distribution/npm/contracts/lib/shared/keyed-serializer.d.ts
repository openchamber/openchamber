export declare const createKeyedSerializer: <Key = string>() => <Result>(key: Key, task: () => Promise<Result>) => Promise<Result>;
