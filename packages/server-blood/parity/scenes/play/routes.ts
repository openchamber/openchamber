import { readFileSync } from 'node:fs';

export type Route = { method: string; path: string; regex: RegExp; requests: number; answered: boolean };

export const parseRoutes = (text: string): Route[] => text.split('\n').slice(1).filter((line) => line.startsWith('04 ')).map((line) => {
  const parts = line.split('\t');
  const method = (parts[1] ?? '').toUpperCase();
  const routePath = parts[2] ?? '';
  const pattern = routePath.split('{}').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+');
  return { method, path: routePath, regex: new RegExp(`^${pattern}$`), requests: 0, answered: false };
});

export const loadRoutes = (file: string): Route[] => parseRoutes(readFileSync(file, 'utf8'));

export const matchRoute = (routes: Route[], method: string, pathname: string): Route | undefined => routes.find((route) => route.method === method && route.regex.test(pathname));

export const coverageOf = (routes: Route[]) => routes.map((route) => ({ method: route.method, path: route.path, requests: route.requests, answered: route.answered }));
