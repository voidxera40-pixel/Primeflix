import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Circle,
  FileText,
  GraduationCap,
  HelpCircle,
  Search,
  Sparkles,
} from 'lucide-react';

interface StudyHubWorldProps {
  onBackToHub: () => void;
}

interface LessonItem {
  id: string;
  title: string;
  subject: string;
  readTime: string;
  summary: string;
  keyPoints: string[];
  formulas: string[];
  quiz: {
    question: string;
    options: string[];
    correctIdx: number;
    explanation: string;
  };
}

interface BatchItem {
  id: string;
  title: string;
  exam: 'JEE' | 'NEET' | 'Boards' | 'Foundation';
  faculty: string;
  chaptersCount: number;
  status: string;
  lessons: LessonItem[];
}

const STUDY_BANNER_IMG = '/src/assets/images/primeflix_study_banner_1795328805034.jpg';

const STUDY_BATCHES: BatchItem[] = [
  {
    id: 'lakshya-jee',
    title: 'Lakshya JEE 2026 — Class 12 Complete',
    exam: 'JEE',
    faculty: 'PRIMEFLIX Study Wing',
    chaptersCount: 42,
    status: 'Notes & PYQs',
    lessons: [
      {
        id: 'jee-electrostatics',
        title: 'Electrostatics: Electric Charge, Coulomb Law & Gauss Theorem',
        subject: 'Physics',
        readTime: '18 min study',
        summary:
          'Master electrostatic force, vector superposition, electric field lines, electric flux, and symmetric Gaussian surface applications for JEE Main & Advanced.',
        keyPoints: [
          'Charge is quantized (q = ±ne) and conserved in an isolated system.',
          'Electrostatic force is central and conservative; work done is path-independent.',
          'Electric field inside a conductor in electrostatic equilibrium is always zero.',
          'Gauss Law relates total outward flux to enclosed charge: Φ = q_enclosed / ε₀.',
        ],
        formulas: [
          'F = k · (q₁q₂) / r², where k = 1/(4πε₀) = 9 × 10⁹ N·m²/C²',
          'E (infinitely long charged wire) = λ / (2πε₀r)',
          'E (infinite plane sheet) = σ / (2ε₀)',
          'U = k · q₁q₂ / r',
        ],
        quiz: {
          question:
            'A point charge q is placed at the center of a cube of side a. What is the electric flux passing through one face of the cube?',
          options: ['q / ε₀', 'q / 6ε₀', 'q / 4ε₀', 'Zero'],
          correctIdx: 1,
          explanation:
            'By symmetry, total flux q/ε₀ divides equally among the 6 faces of the cube, so each face gets q/(6ε₀).',
        },
      },
      {
        id: 'jee-solutions',
        title: 'Solutions: Concentration Terms, Raoult Law & Colligative Properties',
        subject: 'Chemistry',
        readTime: '15 min study',
        summary:
          'High-yield physical chemistry notes covering molarity vs molality, Henry Law, ideal vs non-ideal solutions, azeotropes, and van’t Hoff factor corrections.',
        keyPoints: [
          'Molality (m) and mole fraction (χ) are temperature-independent concentration units.',
          'Positive deviation from Raoult law occurs when A–B interactions are weaker than A–A and B–B.',
          'Colligative properties depend strictly on the number of solute particles, not their chemical nature.',
        ],
        formulas: [
          'ΔP / P° = χ_solute (Relative Lowering of Vapour Pressure)',
          'ΔTb = i · Kb · m  |  ΔTf = i · Kf · m',
          'Osmotic Pressure: π = i · C · R · T',
        ],
        quiz: {
          question: 'Which concentration term changes when temperature increases?',
          options: ['Molality', 'Mole fraction', 'Molarity', 'Mass percentage'],
          correctIdx: 2,
          explanation:
            'Molarity depends on solution volume (moles/litre), and volume expands with temperature.',
        },
      },
      {
        id: 'jee-matrices',
        title: 'Matrices & Determinants: Adjoint, Inverse & Linear Systems',
        subject: 'Mathematics',
        readTime: '20 min study',
        summary:
          'Complete revision of determinant properties, Cayley-Hamilton theorem, rank of a matrix, and consistency criteria for systems of linear equations.',
        keyPoints: [
          'A square matrix A is invertible if and only if |A| ≠ 0 (non-singular).',
          'adj(AB) = adj(B) · adj(A) (reversal law holds for adjoint and inverse).',
          'Every square matrix satisfies its own characteristic equation |A − λI| = 0.',
        ],
        formulas: [
          '|adj(A)| = |A|^(n−1) for n × n matrix',
          'A · adj(A) = |A| · Iₙ',
          '|kA| = kⁿ |A|',
        ],
        quiz: {
          question: 'If A is a 3 × 3 matrix with |A| = 4, what is |adj(A)|?',
          options: ['4', '12', '16', '64'],
          correctIdx: 2,
          explanation: 'Using |adj(A)| = |A|^(n−1), for n = 3 we get 4^(3−1) = 4² = 16.',
        },
      },
    ],
  },
  {
    id: 'yakeen-neet',
    title: 'Yakeen NEET 2026 — Dropper & Revision',
    exam: 'NEET',
    faculty: 'PRIMEFLIX Medical Wing',
    chaptersCount: 38,
    status: 'NCERT Line-by-Line',
    lessons: [
      {
        id: 'neet-reproduction',
        title: 'Human Reproduction: Gametogenesis & Hormonal Regulation',
        subject: 'Biology',
        readTime: '16 min study',
        summary:
          'Line-by-line NCERT summary of spermatogenesis, oogenesis, ovarian follicle maturation, and menstrual cycle hormone peaks.',
        keyPoints: [
          'Spermatogenesis starts at puberty under GnRH stimulation; 1 primary spermatocyte yields 4 sperms.',
          'Oogenesis starts during embryonic development; 1 primary oocyte yields 1 ovum + polar bodies.',
          'LH surge around Day 14 triggers rupture of the Graafian follicle (ovulation).',
          'Corpus luteum secretes progesterone to maintain the endometrium.',
        ],
        formulas: [
          'Hypothalamus (GnRH) → Anterior Pituitary (LH + FSH) → Gonads',
          'FSH → Sertoli cells (Spermiogenesis) | LH → Leydig cells (Androgens)',
        ],
        quiz: {
          question: 'Which hormone reaches its sharp peak immediately before ovulation (LH surge)?',
          options: ['Progesterone', 'Luteinizing Hormone (LH)', 'Oxytocin', 'Prolactin'],
          correctIdx: 1,
          explanation:
            'Rapid secretion of LH leading to its maximum level during the mid-cycle (day 14) induces rupture of the Graafian follicle.',
        },
      },
      {
        id: 'neet-bonding',
        title: 'Chemical Bonding: VSEPR, Hybridisation & MOT Tricks',
        subject: 'Chemistry',
        readTime: '14 min study',
        summary:
          'Fast NEET scoring guide for predicting molecular shapes, lone-pair repulsions, dipole moments, and bond order via Molecular Orbital Theory.',
        keyPoints: [
          'Lone pair–lone pair > lone pair–bond pair > bond pair–bond pair repulsion.',
          'For total electrons = 14 (N₂, CO, NO⁺), bond order is maximum (3.0).',
          'O₂ is paramagnetic due to 2 unpaired electrons in π*2p antibonding orbitals.',
        ],
        formulas: [
          'Steric Number = ½ (V + M − C + A)',
          'Bond Order = ½ (N_b − N_a)',
          'Bond Strength ∝ Bond Order ∝ 1 / Bond Length',
        ],
        quiz: {
          question: 'What is the hybridization and shape of SF₄?',
          options: [
            'sp³d, See-saw',
            'sp³, Tetrahedral',
            'sp³d², Square planar',
            'sp³d, Trigonal bipyramidal',
          ],
          correctIdx: 0,
          explanation:
            'SF₄ has 4 bond pairs and 1 lone pair (Steric number 5 → sp³d), resulting in a see-saw geometry.',
        },
      },
    ],
  },
  {
    id: 'udaan-boards',
    title: 'Udaan Class 10 & 12 Board Booster',
    exam: 'Boards',
    faculty: 'PRIMEFLIX Boards Wing',
    chaptersCount: 24,
    status: 'One-Shot Notes + PYQs',
    lessons: [
      {
        id: 'boards-optics',
        title: 'Ray Optics: Mirror Formula, Lens Maker & Optical Instruments',
        subject: 'Physics',
        readTime: '17 min study',
        summary:
          'Board exam derivation pack covering sign conventions, refraction at spherical surfaces, total internal reflection, prism minimum deviation, and telescopes.',
        keyPoints: [
          'Critical angle depends on refractive index: sin(i_c) = 1 / μ.',
          'At minimum deviation through a prism, angle of incidence equals angle of emergence (i = e).',
          'Power of a lens in dioptres: P = 1 / f(in metres).',
        ],
        formulas: [
          '1/f = 1/v + 1/u (Mirror)  |  1/f = 1/v − 1/u (Lens)',
          '1/f = (μ − 1)(1/R₁ − 1/R₂) (Lens Maker Formula)',
          'μ = sin((A + δm)/2) / sin(A/2)',
        ],
        quiz: {
          question: 'A convex lens of focal length 25 cm has what optical power?',
          options: ['+2 D', '+4 D', '−4 D', '+0.25 D'],
          correctIdx: 1,
          explanation: 'P = 1 / f(m) = 1 / 0.25 m = +4 Dioptres.',
        },
      },
    ],
  },
  {
    id: 'arjuna-foundation',
    title: 'Arjuna Class 11 Foundation Batch',
    exam: 'Foundation',
    faculty: 'PRIMEFLIX Foundation',
    chaptersCount: 31,
    status: 'Core Concepts',
    lessons: [
      {
        id: 'found-kinematics',
        title: 'Kinematics 1D: Equations of Motion & Graph Conversions',
        subject: 'Physics',
        readTime: '14 min study',
        summary:
          'Build intuition for displacement-time, velocity-time, and acceleration-time graphs along with Galileo odd-number ratio for free fall.',
        keyPoints: [
          'Slope of x-t graph gives instantaneous velocity; slope of v-t graph gives acceleration.',
          'Area under v-t graph equals displacement; area under a-t graph gives change in velocity.',
          'In free fall from rest, distances in successive equal seconds follow 1 : 3 : 5 : 7.',
        ],
        formulas: [
          'v = u + at',
          's = ut + ½at²',
          'v² − u² = 2as',
          's_n = u + a(2n − 1)/2',
        ],
        quiz: {
          question: 'The area under a velocity-time graph represents:',
          options: ['Acceleration', 'Displacement', 'Force', 'Momentum'],
          correctIdx: 1,
          explanation: 'Since v = ds/dt, integrating velocity over time (area under v-t curve) gives displacement.',
        },
      },
    ],
  },
];

export const StudyHubWorld: React.FC<StudyHubWorldProps> = ({ onBackToHub }) => {
  const [filter, setFilter] = useState<'All' | 'JEE' | 'NEET' | 'Boards' | 'Foundation'>('All');
  const [search, setSearch] = useState('');
  const [selectedBatch, setSelectedBatch] = useState<BatchItem>(STUDY_BATCHES[0]);
  const [selectedLessonIdx, setSelectedLessonIdx] = useState<number>(0);
  const [selectedQuizAnswer, setSelectedQuizAnswer] = useState<number | null>(null);
  const [completedIds, setCompletedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('primeflix_study_done');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('primeflix_study_done', JSON.stringify(completedIds));
    } catch {
      // ignore
    }
  }, [completedIds]);

  const visibleBatches = STUDY_BATCHES.filter((b) => {
    if (filter !== 'All' && b.exam !== filter) return false;
    if (search.trim() && !b.title.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const activeLesson = selectedBatch.lessons[selectedLessonIdx] || selectedBatch.lessons[0];
  const isCompleted = completedIds.includes(activeLesson.id);

  const toggleCompleted = (lessonId: string) => {
    setCompletedIds((prev) =>
      prev.includes(lessonId) ? prev.filter((id) => id !== lessonId) : [...prev, lessonId]
    );
  };

  return (
    <div className="min-h-screen bg-[#08080a] text-white pb-16">
      <header className="sticky top-0 z-40 bg-[#08080a]/95 backdrop-blur-md border-b border-white/10 px-4 py-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToHub}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              title="Back to PRIMEFLIX Hub"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-[#E50914]" />
              <span className="font-display-brand text-2xl tracking-wider whitespace-nowrap">
                <span className="text-white">PRIMEFLIX </span>
                <span className="text-[#E50914]">STUDY HUB</span>
              </span>
            </div>
          </div>
          <span className="text-xs font-semibold text-neutral-400 whitespace-nowrap">
            {completedIds.length} Completed
          </span>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 pt-6 space-y-6">
        {/* Search & Exam Filter */}
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar">
            {(['All', 'JEE', 'NEET', 'Boards', 'Foundation'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
                  filter === tab
                    ? 'bg-[#E50914] text-white'
                    : 'bg-[#14141a] border border-white/10 text-neutral-300 hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative sm:w-72">
            <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search study batches..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#111116] border border-white/10 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#E50914]"
            />
          </div>
        </div>

        {/* Batches Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {visibleBatches.map((batch) => {
            const active = selectedBatch.id === batch.id;
            return (
              <button
                key={batch.id}
                type="button"
                onClick={() => {
                  setSelectedBatch(batch);
                  setSelectedLessonIdx(0);
                  setSelectedQuizAnswer(null);
                }}
                className={`text-left p-5 rounded-2xl border transition cursor-pointer ${
                  active
                    ? 'bg-[#1a1014] border-[#E50914]'
                    : 'bg-[#101014] border-white/10 hover:border-white/25'
                }`}
              >
                <span className="text-[11px] font-bold tracking-wider uppercase text-[#ff6b6b]">
                  {batch.exam} · {batch.status}
                </span>
                <h3 className="text-base font-bold text-white mt-2 mb-1">{batch.title}</h3>
                <p className="text-xs text-neutral-400">
                  {batch.faculty} · {batch.chaptersCount} Chapters
                </p>
              </button>
            );
          })}
        </div>

        {/* Active Study Workspace (Notes, Formulas & Practice Quiz — Zero Fake Videos) */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-4">
            {/* Hero Study Banner */}
            <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#101014]">
              <div className="h-44 sm:h-52 relative">
                <img
                  src={STUDY_BANNER_IMG}
                  alt={activeLesson.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#101014] via-[#101014]/65 to-black/30" />
                <div className="absolute bottom-4 left-5 right-5 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#ff6b6b] font-bold mb-1">
                      <BookOpen className="w-4 h-4" />
                      <span>{activeLesson.subject}</span>
                      <span>·</span>
                      <span>{activeLesson.readTime}</span>
                    </div>
                    <h2 className="text-lg sm:text-2xl font-extrabold text-white">
                      {activeLesson.title}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleCompleted(activeLesson.id)}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 ${
                      isCompleted
                        ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                        : 'bg-[#E50914] hover:bg-[#f6121d] text-white'
                    }`}
                  >
                    {isCompleted ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        Completed
                      </>
                    ) : (
                      <>
                        <Circle className="w-4 h-4" />
                        Mark Complete
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-6">
                <p className="text-sm text-neutral-300 leading-relaxed">{activeLesson.summary}</p>

                {/* Key Concepts */}
                <div className="space-y-2.5">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#E50914]" />
                    High-Yield Revision Points
                  </h3>
                  <ul className="space-y-2">
                    {activeLesson.keyPoints.map((pt, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2.5 text-sm text-neutral-300 leading-relaxed"
                      >
                        <span className="font-mono-id text-xs font-bold text-[#E50914] mt-0.5">
                          0{i + 1}.
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Formula Sheet */}
                <div className="space-y-2.5 pt-4 border-t border-white/10">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#E50914]" />
                    Key Formulas & Equations
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeLesson.formulas.map((f, i) => (
                      <div
                        key={i}
                        className="p-3 rounded-xl bg-[#16161d] border border-white/10 font-mono-id text-xs text-neutral-100"
                      >
                        {f}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Quick Concept Check Quiz */}
                <div className="space-y-3 pt-4 border-t border-white/10">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-[#E50914]" />
                    Quick Concept Check
                  </h3>
                  <p className="text-sm font-medium text-neutral-200">
                    {activeLesson.quiz.question}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeLesson.quiz.options.map((opt, idx) => {
                      const chosen = selectedQuizAnswer === idx;
                      const isCorrect = idx === activeLesson.quiz.correctIdx;
                      let style = 'bg-[#15151c] border-white/10 text-neutral-200 hover:border-white/30';
                      if (selectedQuizAnswer !== null) {
                        if (isCorrect) {
                          style = 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200';
                        } else if (chosen) {
                          style = 'bg-red-500/15 border-red-400/60 text-red-200';
                        }
                      }
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setSelectedQuizAnswer(idx)}
                          className={`p-3 rounded-xl border text-left text-xs font-semibold transition cursor-pointer ${style}`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {selectedQuizAnswer !== null && (
                    <p className="text-xs text-neutral-300 bg-white/5 border border-white/10 rounded-xl p-3">
                      {activeLesson.quiz.explanation}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Chapter List */}
          <div className="rounded-2xl bg-[#101014] border border-white/10 p-4 space-y-3 h-fit">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#E50914]" />
              Batch Chapters ({selectedBatch.lessons.length})
            </h3>
            <div className="space-y-2">
              {selectedBatch.lessons.map((lesson, idx) => {
                const isSelected = idx === selectedLessonIdx;
                const done = completedIds.includes(lesson.id);
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => {
                      setSelectedLessonIdx(idx);
                      setSelectedQuizAnswer(null);
                    }}
                    className={`w-full text-left p-3 rounded-xl border transition cursor-pointer flex items-start gap-3 ${
                      isSelected
                        ? 'bg-[#E50914]/15 border-[#E50914]/50'
                        : 'bg-[#15151b] border-white/5 hover:border-white/15'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                        done ? 'bg-emerald-500' : 'bg-[#E50914]'
                      }`}
                    >
                      {done || isSelected ? (
                        <CheckCircle2 className="w-4 h-4 text-white" />
                      ) : (
                        <BookOpen className="w-3.5 h-3.5 text-white" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white line-clamp-2">{lesson.title}</p>
                      <p className="text-[11px] text-neutral-400 mt-0.5">
                        {lesson.subject} · {lesson.readTime}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
