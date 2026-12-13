// Formulaires d'origine, un par zone. Modifiables dans Réglages.

export const ZONES = [
  { id: 'cervical', name: 'Rachis cervical', short: 'Cou', group: 'Rachis', hint: 'Mobilité, irradiations, maux de tête.', color: '#ddd6fb' },
  { id: 'lombaire', name: 'Rachis lombaire', short: 'Lo', group: 'Rachis', hint: 'Lombalgie, sciatique, gainage.', color: '#e8e79a' },
  { id: 'epaule', name: 'Épaule', short: 'Ép', group: 'Membre supérieur', hint: 'Coiffe, capsulite, instabilité.', color: '#bfeccd', sided: true },
  { id: 'main', name: 'Coude, poignet, main', short: 'Ma', group: 'Membre supérieur', hint: 'Préhension, tendinopathies.', color: '#fbd4cf', sided: true },
  { id: 'hanche', name: 'Hanche', short: 'Ha', group: 'Membre inférieur', hint: 'Prothèse, arthrose, marche.', color: '#cfe6fb', sided: true },
  { id: 'genou', name: 'Genou', short: 'Ge', group: 'Membre inférieur', hint: 'Ligaments, ménisque, prothèse.', color: '#fde3bd', sided: true },
  { id: 'cheville', name: 'Cheville et pied', short: 'Ch', group: 'Membre inférieur', hint: 'Entorse, appui, équilibre.', color: '#d5f0ee', sided: true },
  { id: 'autre', name: 'Autre', short: '+', group: 'Libre', hint: 'Neuro, gériatrie, respiratoire.', color: '#e9e9ef' },
];

export const FIELD_TYPES = {
  text: 'Texte court', long: 'Texte long', num: 'Nombre', lr_num: 'Nombre droite / gauche',
  lr_force: 'Force 0 à 5 droite / gauche', posneg: 'Positif / négatif', posneg_lr: 'Positif / négatif D / G',
  eva: 'Échelle 0 à 10', choice: 'Un choix', multi: 'Plusieurs choix',
};

const f = (id, label, type, extra = {}) => ({ id, label, type, ...extra });
const text = (id, label) => f(id, label, 'text');
const long = (id, label) => f(id, label, 'long');
const deg = (id, label) => f(id, label, 'lr_num', { unit: '°' });
const sdeg = (id, label) => f(id, label, 'num', { unit: '°' });
const cm = (id, label) => f(id, label, 'num', { unit: 'cm' });
const force = (id, label) => f(id, label, 'lr_force');
const test = (id, label) => f(id, label, 'posneg');
const testlr = (id, label) => f(id, label, 'posneg_lr');

const SPECIFIC = {
  cervical: {
    amp: [sdeg('flex', 'Flexion'), sdeg('ext', 'Extension'), deg('rot', 'Rotation'), deg('incl', 'Inclinaison')],
    force: [force('flechc', 'Fléchisseurs profonds du cou'), force('extc', 'Extenseurs du cou'), force('trap', 'Trapèzes')],
    tests: [testlr('spurling', 'Test de Spurling'), test('distraction', 'Test de distraction'), testlr('ulnt', 'Mise en tension neurale (ULNT)')],
  },
  lombaire: {
    amp: [sdeg('flex', 'Flexion'), sdeg('ext', 'Extension'), deg('incl', 'Inclinaison'), deg('rot', 'Rotation'), cm('dds', 'Distance doigts-sol'), cm('schober', 'Test de Schober')],
    force: [force('abdo', 'Abdominaux'), force('spin', 'Spinaux'), force('mfess', 'Moyen fessier'), force('gfess', 'Grand fessier')],
    tests: [testlr('lasegue', 'Signe de Lasègue'), testlr('leri', 'Signe de Léri'), f('sorensen', 'Test de Sorensen', 'num', { unit: 's' }), f('shirado', 'Test de Shirado', 'num', { unit: 's' })],
  },
  epaule: {
    amp: [deg('antep', 'Antépulsion'), deg('abd', 'Abduction'), deg('re', 'Rotation externe'), deg('ri', 'Rotation interne'), deg('retro', 'Rétropulsion')],
    force: [force('supra', 'Supra-épineux'), force('infra', 'Infra-épineux'), force('subsc', 'Subscapulaire'), force('delt', 'Deltoïde')],
    tests: [testlr('jobe', 'Test de Jobe'), testlr('neer', 'Test de Neer'), testlr('hawkins', 'Test de Hawkins'), testlr('gerber', 'Lift-off de Gerber'), testlr('apprehension', 'Test d\'appréhension')],
  },
  main: {
    amp: [deg('flexc', 'Flexion du coude'), deg('extc', 'Extension du coude'), deg('pron', 'Pronation'), deg('supin', 'Supination'), deg('flexp', 'Flexion du poignet'), deg('extp', 'Extension du poignet')],
    force: [force('biceps', 'Biceps'), force('triceps', 'Triceps'), f('grip', 'Force de poigne', 'lr_num', { unit: 'kg' })],
    tests: [testlr('cozen', 'Test de Cozen'), testlr('finkelstein', 'Test de Finkelstein'), testlr('phalen', 'Test de Phalen'), testlr('tinel', 'Signe de Tinel')],
  },
  hanche: {
    amp: [deg('flex', 'Flexion'), deg('ext', 'Extension'), deg('abd', 'Abduction'), deg('add', 'Adduction'), deg('rl', 'Rotation latérale'), deg('rm', 'Rotation médiale')],
    force: [force('psoas', 'Psoas'), force('mfess', 'Moyen fessier'), force('gfess', 'Grand fessier'), force('quad', 'Quadriceps')],
    tests: [testlr('fadir', 'Test FADIR'), testlr('faber', 'Test de Faber'), testlr('trendelenburg', 'Signe de Trendelenburg'), testlr('thomas', 'Test de Thomas')],
  },
  genou: {
    amp: [deg('flex', 'Flexion'), deg('ext', 'Extension'), f('perim', 'Périmètre à 10 cm', 'lr_num', { unit: 'cm' })],
    force: [force('quad', 'Quadriceps'), force('isch', 'Ischio-jambiers'), force('mfess', 'Moyen fessier')],
    tests: [testlr('lachman', 'Test de Lachman'), testlr('tiroir', 'Tiroir postérieur'), testlr('valgus', 'Stress en valgus'), testlr('varus', 'Stress en varus'), testlr('mcmurray', 'Test de McMurray'), testlr('rabot', 'Signe du rabot')],
  },
  cheville: {
    amp: [deg('fd', 'Flexion dorsale'), deg('fp', 'Flexion plantaire'), deg('inv', 'Inversion'), deg('ev', 'Éversion'), f('perim', 'Périmètre bimalléolaire', 'lr_num', { unit: 'cm' })],
    force: [force('tibant', 'Tibial antérieur'), force('triceps', 'Triceps sural'), force('fib', 'Fibulaires'), force('tibpost', 'Tibial postérieur')],
    tests: [testlr('tiroir', 'Tiroir antérieur'), testlr('talar', 'Inclinaison talaire'), testlr('thompson', 'Test de Thompson'), f('unipodal', 'Appui unipodal', 'lr_num', { unit: 's' })],
  },
  autre: {
    amp: [long('amplitudes', 'Amplitudes et mobilité')],
    force: [long('forcelibre', 'Force et motricité')],
    tests: [f('tug', 'Timed Up and Go', 'num', { unit: 's' }), f('marche6', 'Test de marche de 6 minutes', 'num', { unit: 'm' }), long('testslibres', 'Autres tests')],
  },
};

export function defaultTemplate(zone) {
  const s = SPECIFIC[zone];
  return structuredClone({
    sections: [
      { id: 'anamnese', name: 'Anamnèse', fields: [long('motif', 'Motif de consultation'), long('histoire', 'Histoire de la maladie'), long('atcd', 'Antécédents'), text('traitement', 'Traitements'), text('activite', 'Profession et activités'), text('imagerie', 'Imagerie et examens')] },
      { id: 'douleur', name: 'Douleur', fields: [
        f('eva_repos', 'Douleur au repos (EVA)', 'eva'), f('eva_effort', 'Douleur à l\'effort (EVA)', 'eva'),
        f('type', 'Type de douleur', 'choice', { options: ['Mécanique', 'Inflammatoire', 'Neuropathique', 'Mixte'] }),
        f('aggrave', 'Aggravée par', 'multi', { options: ['Position assise', 'Station debout', 'Marche', 'Mouvement', 'Port de charge', 'Nuit'] }),
        f('soulage', 'Soulagée par', 'multi', { options: ['Repos', 'Mouvement', 'Chaleur', 'Froid', 'Antalgiques'] }),
        long('douleur_com', 'Commentaire')] },
      { id: 'amplitudes', name: 'Amplitudes', fields: s.amp },
      { id: 'force', name: 'Force', fields: s.force },
      { id: 'tests', name: 'Tests', fields: s.tests },
      { id: 'objectifs', name: 'Objectifs', fields: [long('obj_patient', 'Objectifs du patient'), long('obj_kine', 'Objectifs de rééducation'), long('plan', 'Plan de traitement'), f('seances', 'Séances prévues', 'num'), long('conclusion', 'Conclusion pour le médecin')] },
    ],
  });
}
