/**
 * Three ways in from the home page, at most three steps each. Every step points at a page that exists
 * (tested in paths.test.ts against the router's page list).
 */
export interface PathStep { to: string; key: string }
export interface UserPath { id: 'judge' | 'company' | 'school'; icon: string; steps: PathStep[] }

export const PATHS: UserPath[] = [
  { id: 'judge', icon: '🏅', steps: [
    { to: '/scout?cell=cn2312_05738&body=moon', key: 'judge1' },
    { to: '/trust', key: 'judge2' },
    { to: '/field', key: 'judge3' },
  ] },
  { id: 'company', icon: '🏢', steps: [
    { to: '/companies', key: 'company1' },
    { to: '/scout?tab=land', key: 'company2' },
    { to: '/sources', key: 'company3' },
  ] },
  { id: 'school', icon: '🎓', steps: [
    { to: '/learn', key: 'school1' },
    { to: '/play', key: 'school2' },
    { to: '/live', key: 'school3' },
  ] },
];
