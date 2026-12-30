import { colletFor, isRound, notPlannedFor, toolsThatFit, type Catalog, type CatalogEntry, type Mill, type Tool } from '@metal-made/catalog';
import type { ReactNode } from 'react';
import text from '../config/text.json';
import { Fold } from '../ui/Fold';
import { familyNames, fill, showAmount, showNumber } from '../ui/format';
import { References } from '../ui/References';
import { ValueList, type Row } from '../ui/ValueList';

const t = text.values;

function millGroups(mill: Mill, changeTested: boolean): { title: string; rows: Row[] }[] {
  return [
    {
      title: text.groups.reach,
      rows: [
        { label: t.travelX, value: mill.travel.x },
        { label: t.travelY, value: mill.travel.y },
        { label: t.travelZ, value: mill.travel.z },
        ...mill.turning.map((a) => ({ label: fill(t.turning, { axis: a.letter }), value: a })),
      ],
    },
    {
      title: text.groups.speeds,
      rows: [
        { label: t.spindle, value: mill.spindle },
        { label: t.maxFeed, value: mill.maxFeed },
        ...mill.turning.map((a) => ({ label: fill(t.maxTurnRate, { axis: a.letter }), value: a.maxRate })),
      ],
    },
    {
      title: text.groups.table,
      rows: [
        ...(mill.turning.length ? [{ label: t.tableOffset, value: mill.tableOffset }] : []),
        { label: t.maxTableLoad, value: mill.maxTableLoad },
        ...(mill.probe
          ? [
              { label: t.probeDiameter, value: mill.probe.maxDiameter },
              { label: t.probeStickOut, value: mill.probe.maxStickOut },
            ]
          : []),
      ],
    },
    {
      title: text.groups.files,
      rows: [
        { label: t.extension, value: mill.controller.fileExtension },
        { label: t.maxFileSize, value: mill.controller.maxFileSize },
        { label: t.toolChange, value: changeTested ? text.toolChange.tested : text.toolChange.untested },
      ],
    },
  ];
}

/** What a tool means for the design: the corners it leaves, and how deep it gets along a wall. */
function ToolNote({ tool }: { tool: Tool }) {
  const why = notPlannedFor(tool);
  const size = { radius: showNumber(tool.diameter.value / 2, 2), depth: showNumber((tool.reach ?? tool.cuttingLength).value, 1) };
  return (
    <>
      <small className="note">
        {fill(text.tools.design, size)} {isRound(tool) && text.tools.designRound}
      </small>
      {why && <small className="note warn">{text.tools.notPlanned[why]}</small>}
    </>
  );
}

const thinFirst = (tools: Tool[]) => [...tools].sort((a, b) => a.diameter.value - b.diameter.value);

function toolRows(tool: Tool, { holders }: Catalog, mill: Mill): Row[] {
  const holder = holders.find((h) => mill.holders.includes(h.id) && colletFor(tool, h));
  return [
    { label: t.shape, value: text.tools.shapes[tool.shape] },
    ...(tool.product ? [{ label: t.product, value: `${tool.product.maker} ${tool.product.number}`, from: tool.product }] : []),
    { label: t.diameter, value: tool.diameter },
    { label: t.flutes, value: tool.flutes },
    { label: t.cuttingLength, value: tool.cuttingLength },
    ...(tool.reach ? [{ label: t.reach, value: tool.reach }] : []),
    { label: t.shankDiameter, value: tool.shankDiameter },
    ...(holder ? [{ label: t.collet, value: { value: colletFor(tool, holder)!, unit: holder.collets!.unit, from: holder.collets!.from }, entry: holder }] : []),
    ...(tool.overallLength ? [{ label: t.overallLength, value: tool.overallLength }] : []),
    tool.cuts ? { label: t.cuts, value: familyNames(tool.cuts.families), from: tool.cuts } : { label: t.cuts, value: text.tools.cutsUnknown },
  ];
}

interface ListProps<T> {
  /** Side by side, for a long list. */
  wide?: boolean;
  entries: T[];
  rows: (entry: T) => Row[];
  note?: (entry: T) => ReactNode;
  /** Shown below its values. */
  more?: (entry: T) => ReactNode;
}

function List<T extends CatalogEntry>({ wide, entries, rows, note, more }: ListProps<T>) {
  return (
    <div className={wide ? 'entries' : undefined}>
      {entries.map((entry) => (
        <details key={entry.id}>
          <summary>
            {entry.name}
            {note?.(entry)}
          </summary>
          <ValueList entry={entry} rows={rows(entry)} />
          {more?.(entry)}
        </details>
      ))}
    </div>
  );
}

function Entries<T extends CatalogEntry>({ title, ...list }: ListProps<T> & { title: string }) {
  return (
    <section>
      <h2>{title}</h2>
      <List {...list} />
    </section>
  );
}

interface Props {
  catalog: Catalog;
  mill: Mill;
  changeTested: boolean;
  onMill: (id: string) => void;
}

export function Workshop({ catalog, mill, changeTested, onMill }: Props) {
  const fixtures = catalog.fixtures.filter((f) => mill.fixtures.includes(f.id));
  const holders = catalog.holders.filter((h) => mill.holders.includes(h.id));
  const fitting = thinFirst(toolsThatFit(catalog, mill));
  const others = fitting.filter(notPlannedFor);
  const tools = (entries: Tool[]) => <List entries={entries} rows={(e) => toolRows(e, catalog, mill)} wide note={(e) => <ToolNote tool={e} />} more={(e) => <References entry={e} />} />;
  return (
    <section>
      <h1>{text.workshop.title}</h1>
      <p className="intro">{text.workshop.intro}</p>
      <label className="pick">
        {text.workshop.mill}
        <select value={mill.id} onChange={(e) => onMill(e.target.value)}>
          {catalog.mills.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <div className="groups">
        {millGroups(mill, changeTested).map((group) => (
          <section key={group.title}>
            <h2>{group.title}</h2>
            <ValueList entry={mill} rows={group.rows} />
          </section>
        ))}
      </div>
      <section>
        <h2>{text.workshop.tools}</h2>
        <p className="soft">{text.tools.intro}</p>
        {tools(fitting.filter((e) => !notPlannedFor(e)))}
        {others.length > 0 && <Fold title={fill(text.workshop.otherTools, { n: String(others.length) })}>{tools(others)}</Fold>}
      </section>
      <div className="groups">
        <Entries
          title={text.workshop.holders}
          entries={holders}
          rows={(e) => [
            { label: t.length, value: e.length },
            { label: t.nutRadius, value: e.nutRadius },
          ]}
        />
        {fixtures.length > 0 && (
          <Entries
            title={text.workshop.fixtures}
            entries={fixtures}
            rows={(e) => [
              { label: t.bar, value: e.bar },
              { label: t.collets, value: e.collets.sizes.map((s) => showAmount({ ...e.collets, value: s })).join(', '), from: e.collets },
              { label: t.grip, value: e.grip },
              { label: t.below, value: e.below },
              { label: t.nutRadius, value: e.nut.radius },
            ]}
          />
        )}
        <section>
          <h2>{text.workshop.materials}</h2>
          <p>{fill(text.workshop.materialsNote, { n: String(catalog.materials.length) })}</p>
          <a className="button" href="#materials">
            {text.workshop.openMaterials}
          </a>
        </section>
      </div>
    </section>
  );
}
