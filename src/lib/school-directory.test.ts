import { describe, expect, it } from 'vitest';
import type { RegisteredSchool } from './school-registry';
import { directoryPageNumbers, filterSchoolDirectory, schoolLevels, schoolProjectName, schoolTypeBadge, searchSchools } from './school-directory';

// No shared test factories exist in this repository; this local factory builds a minimal valid registration.
function school(id: string, name: string, schoolType: string | undefined, extra: Partial<RegisteredSchool> = {}): RegisteredSchool {
  return { id, enabled: true, name, nickname: name, schoolType, logoUrl: '', videoUrl: '', firebaseConfig: {} as RegisteredSchool['firebaseConfig'], ...extra };
}

function directory(): RegisteredSchool[] {
  return [
    school('san-roque', 'San Roque Elementary School', 'ES', { schoolInfo: { id: '123456', region: 'V', divisionOffice: 'Sorsogon', district: 'North' } }),
    school('bulan-nhs', 'Bulan National High School', 'JHS_SHS', { schoolInfo: { id: '300001', region: 'V', divisionOffice: 'Sorsogon', district: 'South' } }),
    school('city-shs', 'City Senior High School', 'SHS'),
    school('legacy', 'Abuyog Elementary School', undefined),
  ];
}

describe('schoolLevels', () => {
  it('maps each school type to the levels it offers', () => {
    expect(schoolLevels({ schoolType: 'ES' })).toEqual(['elementary']);
    expect(schoolLevels({ schoolType: 'JHS' })).toEqual(['junior-high']);
    expect(schoolLevels({ schoolType: 'JHS_SHS' })).toEqual(['junior-high', 'senior-high']);
    expect(schoolLevels({ schoolType: 'SHS' })).toEqual(['senior-high']);
  });

  it('treats an untagged legacy school as elementary', () => {
    expect(schoolLevels({ schoolType: undefined })).toEqual(['elementary']);
  });

  it('matches no level for an unsupported school type', () => {
    expect(schoolLevels({ schoolType: 'COLLEGE' })).toEqual([]);
  });
});

describe('schoolTypeBadge', () => {
  it('shows the level and grade range of a Grades 7–12 school', () => {
    expect(schoolTypeBadge({ schoolType: 'JHS_SHS' })).toBe('Junior & Senior High · 7–12');
  });
});

describe('filterSchoolDirectory', () => {
  it('counts a Grades 7–12 school under both Junior High and Senior High', () => {
    expect(filterSchoolDirectory(directory(), '', 'all').counts).toEqual({ all: 4, elementary: 2, 'junior-high': 1, 'senior-high': 2 });
  });

  it('shows only schools offering Senior High under the Senior High filter', () => {
    expect(filterSchoolDirectory(directory(), '', 'senior-high').schools.map(item => item.id)).toEqual(['bulan-nhs', 'city-shs']);
  });

  it('lists every enabled school alphabetically under All schools', () => {
    const disabled = { ...school('off', 'Aaa Disabled School', 'ES'), enabled: false } as unknown as RegisteredSchool;
    expect(filterSchoolDirectory([...directory(), disabled], '', 'all').schools.map(item => item.name)).toEqual([
      'Abuyog Elementary School', 'Bulan National High School', 'City Senior High School', 'San Roque Elementary School',
    ]);
  });

  it('lists schools from the oldest registration to the newest', () => {
    const schools = [
      school('mavfnhs', 'Mavfnhs', 'JHS_SHS', { registeredAt: '2026-11-20' }),
      school('panag', 'Panag ES', 'ES', { registeredAt: '2025-08-04' }),
      school('san-roque', 'San Roque ES', 'ES', { registeredAt: '2024-06-03' }),
      school('inopawan', 'Inopawan ES', 'ES', { registeredAt: '2026-01-15' }),
      school('mapaso', 'Mapaso ES', 'ES', { registeredAt: '2025-02-10' }),
    ];
    expect(filterSchoolDirectory(schools, '', 'all').schools.map(item => item.id))
      .toEqual(['san-roque', 'mapaso', 'panag', 'inopawan', 'mavfnhs']);
  });

  it('places undated schools after dated ones, alphabetically, and breaks date ties by name', () => {
    const schools = [
      school('zeta', 'Zeta ES', 'ES'),
      school('beta', 'Beta ES', 'ES', { registeredAt: '2025-01-01' }),
      school('alpha', 'Alpha ES', 'ES', { registeredAt: '2025-01-01' }),
      school('gamma', 'Gamma ES', 'ES', { registeredAt: 'not a date' }),
      school('old', 'Old ES', 'ES', { registeredAt: '2024-01-01' }),
    ];
    expect(filterSchoolDirectory(schools, '', 'all').schools.map(item => item.id)).toEqual(['old', 'alpha', 'beta', 'gamma', 'zeta']);
  });

  it('keeps the closest name match first when searching, then registration order', () => {
    const schools = [
      school('new-sr', 'San Roque ES', 'ES', { registeredAt: '2026-01-01' }),
      school('old-other', 'Old School', 'ES', { registeredAt: '2020-01-01', schoolInfo: { region: '', divisionOffice: '', district: 'San Roque' } }),
    ];
    expect(searchSchools(schools, 'san roque').map(item => item.id)).toEqual(['new-sr', 'old-other']);
  });

  it('numbers every page when there are few, and windows long page lists with gaps', () => {
    expect(directoryPageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(directoryPageNumbers(5, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(directoryPageNumbers(1, 12)).toEqual([1, 2, 'gap', 12]);
    expect(directoryPageNumbers(6, 12)).toEqual([1, 'gap', 5, 6, 7, 'gap', 12]);
    expect(directoryPageNumbers(12, 12)).toEqual([1, 'gap', 11, 12]);
  });

  it('recounts every filter from the search results', () => {
    expect(filterSchoolDirectory(directory(), 'sorsogon', 'all').counts).toEqual({ all: 2, elementary: 1, 'junior-high': 1, 'senior-high': 1 });
  });

  it('returns no schools and zero counts when nothing matches the search', () => {
    expect(filterSchoolDirectory(directory(), 'unregistered place', 'all')).toEqual({
      schools: [], counts: { all: 0, elementary: 0, 'junior-high': 0, 'senior-high': 0 },
    });
  });
});

describe('searchSchools', () => {
  it('finds a school by its DepEd school ID', () => {
    expect(searchSchools(directory(), '123456').map(item => item.id)).toEqual(['san-roque']);
  });

  it('finds a school by its district', () => {
    expect(searchSchools(directory(), 'south').map(item => item.id)).toEqual(['bulan-nhs']);
  });

  it('ignores letter case and accents', () => {
    expect(searchSchools(directory(), 'SÁN rOque').map(item => item.id)).toEqual(['san-roque']);
  });

  it('ranks a school name prefix ahead of matches in other fields', () => {
    const schools = [...directory(), school('high-view', 'High View Academy', 'JHS')];
    expect(searchSchools(schools, 'high').map(item => item.id)[0]).toBe('high-view');
  });

  it('finds a school by its project name', () => {
    const schools = [...directory(), school('hub', 'Hub Elementary School', 'ES', { projectName: 'Sample Learning Hub' })];
    expect(searchSchools(schools, 'learning hub').map(item => item.id)).toEqual(['hub']);
  });

  it('ranks a project name prefix ahead of matches in other fields', () => {
    const schools = [...directory(), school('north-star', 'Zamora Elementary School', 'ES', { projectName: 'North Star Portal' })];
    expect(searchSchools(schools, 'north').map(item => item.id)[0]).toBe('north-star');
  });
});

describe('schoolProjectName', () => {
  it('returns the trimmed project name', () => {
    expect(schoolProjectName({ name: 'San Roque Elementary School', projectName: '  Sample Learning Hub ' })).toBe('Sample Learning Hub');
  });

  it('returns nothing when the school has no project name', () => {
    expect(schoolProjectName({ name: 'San Roque Elementary School', projectName: '   ' })).toBe('');
    expect(schoolProjectName({ name: 'San Roque Elementary School' })).toBe('');
  });

  it('returns nothing when the project name only repeats the school name', () => {
    expect(schoolProjectName({ name: 'San Roque Elementary School', projectName: 'san roque elementary school' })).toBe('');
  });
});
