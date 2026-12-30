import { madeForOther, mayCut, sourceOf, toolsToPlanWith, type Catalog, type Material, type Mill, type Report, type Tool } from '@metal-made/catalog';
import { inMaterial, likeCut, suggestCutting, type CutRecord } from '@metal-made/job';
import { Fragment, useState } from 'react';
import preferred from '../config/job.json';
import text from '../config/text.json';
import type { CutsState } from '../job/use-cuts';
import type { JobState } from '../job/use-job';
import { Cited } from '../ui/Cited';
import { fill, showNumber } from '../ui/format';
import { References } from '../ui/References';
import { ValueList } from '../ui/ValueList';

const t = text.materials;
const COLUMNS = Object.keys(t.columns).length;
const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });
/** Families in the order of the text file, then any that it doesn't name. */
const familiesOf = (materials: Material[]) => [...new Set([...Object.keys(t.families), ...materials.map((m) => m.family)])].filter((f) => materials.some((m) => m.family === f));
const familyName = (family: string) => (t.families as Record<string, string>)[family] ?? family;
/** Only what the report says. */
const saidBy = (report: Report) =>
  (Object.keys(t.reported) as (keyof typeof t.reported)[]).flatMap((key) => (report[key] === null ? [] : fill(t.reported[key], { n: showNumber(report[key], 3) }))).join(', ');

function Reports({ material, reports }: { material: Material; reports: Report[] }) {
  return (
    <>
      <h3>{t.reports}</h3>
      <p className="soft">{t.reportsNote}</p>
      <ul className="reports">
        {reports.map((r) => {
          return (
            <li key={`${r.from} ${r.spindle} ${r.diameter}`}>
              <strong>
                {r.by}, {r.mill}
              </strong>
              <span className={r.went === 'badly' ? 'bad' : r.went === 'well' ? 'good' : 'soft'}> {r.went ? t.went[r.went] : t.advice}</span>
              <div>
                {saidBy(r)}
              </div>
              <small>
                {r.note} <Cited {...sourceOf(material, r)} />
              </small>
            </li>
          );
        })}
      </ul>
    </>
  );
}

interface CutProps {
  cut: CutRecord;
  onUse: () => void;
  onRemove: () => void;
}
function OwnCut({ cut, onUse, onRemove }: CutProps) {
  return (
    <li>
      <strong>
        {day.format(cut.at)}
        {cut.part && `, ${cut.part}`}
      </strong>
      <span className={cut.went === 'badly' ? 'bad' : cut.went === 'well' ? 'good' : 'soft'}> {t.went[cut.went]}</span>
      {cut.tools.map(({ id, name, cutting }, i) => (
        <div key={`${id} ${i}`}>
          {name}: {fill(t.used, { spindle: showNumber(cutting.spindle!, 0), feed: showNumber(cutting.feed!, 0), depth: showNumber(cutting.depthPerPass!, 2) })}
        </div>
      ))}
      {cut.note && <p>{cut.note}</p>}
      <button type="button" className="link" onClick={onUse}>
        {t.useCut}
      </button>
      <button type="button" className="link" onClick={() => confirm(t.sure) && onRemove()}>
        {t.remove}
      </button>
    </li>
  );
}

interface Props {
  catalog: Catalog;
  mill: Mill;
  state: JobState;
  cuts: CutsState;
}

/** Every material with the settings the app suggests, where they come from, what others report and what the person found. */
export function Materials({ catalog, mill, state: { job, change }, cuts }: Props) {
  const tools = toolsToPlanWith(catalog, mill);
  const [toolId, setToolId] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const byId = (id: string | null | undefined) => tools.find((o) => o.id === id);
  const tool: Tool = byId(toolId) ?? byId(job.tools[0]?.toolId) ?? byId(preferred.tool) ?? tools[0]!;
  const chosen = job.materialId ?? preferred.material;
  const own = cuts.cuts.filter((c) => c.millId === mill.id);

  const row = (material: Material) => {
    const { spindle, feed, depthPerPass } = suggestCutting(material, tool, mill);
    const isOpen = open === material.id;
    const mine = own.filter((c) => c.materialId === material.id);
    const { cutting } = material;
    return (
      <Fragment key={material.id}>
        <tr className={isOpen ? 'open' : undefined}>
          <th scope="row">
            <button type="button" className="link" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : material.id)}>
              {material.name}
            </button>
            <small className="marks">
              {material.id === chosen && <span>{t.chosen}</span>}
              {material.notReady && <span className="warn">{t.notReady}</span>}
              {material.beta && <span className="warn">{t.beta}</span>}
              {(madeForOther(tool, material) || !mayCut(tool, material)) && <span className="warn">{t.otherTool}</span>}
            </small>
          </th>
          <td>{showNumber(spindle, 0)}</td>
          <td>{showNumber(feed, 0)}</td>
          <td>{showNumber(depthPerPass, 2)}</td>
          <td className="wide">{(material.reports?.length ?? 0) || ''}</td>
          <td className="wide">{mine.length || ''}</td>
        </tr>
        {isOpen && (
          <tr>
            <td colSpan={COLUMNS}>
              {material.notReady && <p className="warn">{fill(text.plan.findings['material-not-ready'].why, { material: material.name, why: material.notReady.why })}</p>}
              {material.beta && (
                <p className="warn">
                  <strong>{text.plan.beta}</strong> {material.beta.why}
                </p>
              )}
              {material.care && (
                <p>
                  <strong>{t.care}</strong> {material.care.text}
                </p>
              )}
              {!material.notReady && (
                <p>
                  <a className="button" href="#plan" onClick={() => change((j) => inMaterial(j, material.id))}>
                    {t.use}
                  </a>
                </p>
              )}
              {mine.length > 0 && (
                <>
                  <h3>{t.yours}</h3>
                  <ul className="reports">
                    {mine.map((cut) => (
                      <OwnCut
                        key={cut.at}
                        cut={cut}
                        onUse={() => {
                          change((j) => likeCut(j, cut));
                          location.hash = 'plan';
                        }}
                        onRemove={() => cuts.remove(cut.at)}
                      />
                    ))}
                  </ul>
                </>
              )}
              <h3>{t.suggested}</h3>
              <p className="soft">{t.suggestedNote}</p>
              <ValueList
                entry={material}
                rows={[
                  { label: text.values.spindle, value: cutting.spindle },
                  { label: text.values.chipPerTooth, value: cutting.chipPerTooth },
                  { label: text.values.depthPerPass, value: cutting.depthPerPass },
                  ...(cutting.carefulDepth ? [{ label: text.values.carefulDepth, value: cutting.carefulDepth }] : []),
                  ...(cutting.finishDepth ? [{ label: text.values.finishDepth, value: cutting.finishDepth }] : []),
                  { label: text.plan.shareOfTool, value: cutting.sidewaysStep },
                  { label: text.plan.values.rampAngle, value: cutting.rampAngle },
                  { label: text.values.density, value: material.density },
                  { label: text.values.stiffness, value: material.stiffness },
                ]}
              />
              <References entry={material} />
              {material.reports && <Reports material={material} reports={material.reports} />}
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  return (
    <section className="materials">
      <h1>{t.title}</h1>
      <p className="intro">{t.intro}</p>
      <label className="pick">
        {t.tool}
        <select value={tool.id} onChange={(e) => setToolId(e.target.value)}>
          {tools.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <table>
        <thead>
          <tr>
            {Object.entries(t.columns).map(([key, label]) => (
              <th key={key} scope="col" className={key === 'reports' || key === 'yours' ? 'wide' : undefined}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        {familiesOf(catalog.materials).map((family) => (
          <tbody key={family}>
            <tr className="family">
              <th colSpan={COLUMNS} scope="rowgroup">
                {familyName(family)}
              </th>
            </tr>
            {catalog.materials.filter((m) => m.family === family).map(row)}
          </tbody>
        ))}
      </table>
      <h2>{t.yours}</h2>
      {own.length === 0 ? (
        <p>{t.noCuts}</p>
      ) : (
        <p>
          {fill(t.copyNote, { n: String(own.length) })}{' '}
          <button type="button" onClick={() => navigator.clipboard.writeText(JSON.stringify(own, null, 2)).then(() => setCopied(true), () => setCopied(false))}>
            {t.copy}
          </button>{' '}
          <span role="status">{copied === null ? '' : copied ? t.copied : t.notCopied}</span>
        </p>
      )}
    </section>
  );
}
