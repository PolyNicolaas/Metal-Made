import type { Catalog, CatalogEntry, Mill } from '@metal-made/catalog';
import text from '../config/text.json';
import { fill } from '../ui/format';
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

function Entries<T extends CatalogEntry>({ title, entries, rows }: { title: string; entries: T[]; rows: (entry: T) => Row[] }) {
  return (
    <section>
      <h2>{title}</h2>
      {entries.map((entry) => (
        <details key={entry.id}>
          <summary>{entry.name}</summary>
          <ValueList entry={entry} rows={rows(entry)} />
        </details>
      ))}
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
  const holders = catalog.holders.filter((h) => mill.holders.includes(h.id));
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
      <div className="groups">
        <Entries
          title={text.workshop.tools}
          entries={catalog.tools}
          rows={(e) => [
            { label: t.diameter, value: e.diameter },
            { label: t.flutes, value: e.flutes },
            { label: t.cuttingLength, value: e.cuttingLength },
            { label: t.shankDiameter, value: e.shankDiameter },
          ]}
        />
        <Entries
          title={text.workshop.holders}
          entries={holders}
          rows={(e) => [
            { label: t.length, value: e.length },
            { label: t.nutRadius, value: e.nutRadius },
          ]}
        />
        <Entries
          title={text.workshop.materials}
          entries={catalog.materials}
          rows={(e) => [
            { label: t.spindle, value: e.cutting.spindle },
            { label: t.chipPerTooth, value: e.cutting.chipPerTooth },
            { label: t.depthPerPass, value: e.cutting.depthPerPass },
            ...(e.cutting.carefulDepth ? [{ label: t.carefulDepth, value: e.cutting.carefulDepth }] : []),
            ...(e.cutting.finishDepth ? [{ label: t.finishDepth, value: e.cutting.finishDepth }] : []),
            { label: t.density, value: e.density },
          ]}
        />
      </div>
    </section>
  );
}
