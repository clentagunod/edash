import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import LegacyPage from './LegacyPage';
import html from './markup/masterlist.htm?raw';
import { requireAuth } from '../lib/auth';
import { initLearnerListPage } from '../lib/learner-list';
import { getSchoolStructureConfig } from '../lib/school-structure-store';

export default function CustomProgramPage() {
  const { programId = '' } = useParams();
  const [definition, setDefinition] = useState<{ label: string; active: boolean; legacyField?: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { let active = true; void getSchoolStructureConfig().then(config => {
    const value = config.programs.find(program => program.id === programId && !program.legacyField);
    if (active) { setDefinition(value || null); setLoaded(true); }
  }).catch(() => { if (active) { setDefinition(null); setLoaded(true); } }); return () => { active = false; }; }, [programId]);
  if (!loaded) return <main className="page"><div className="page-header"><h1>Loading program</h1></div></main>;
  if (!definition?.active) return <main className="page"><div className="page-header"><h1>Program unavailable</h1><p className="desc">This school program is inactive or has been removed.</p></div></main>;
  return <LegacyPage html={html} title={`${definition.label} learners`} onMount={async () => {
    await requireAuth();
    await initLearnerListPage({ program: programId, activeNavKey: `program-${programId}`, title: `${definition.label} learners` });
  }} />;
}
