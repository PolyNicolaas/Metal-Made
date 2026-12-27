import text from '../config/text.json';
import { fill, showAmount, showNumber } from '../ui/format';

/** The program as the mill will read it. */
export function GcodeView({ gcode }: { gcode: string }) {
  const lines = gcode.split('\n').length - 1;
  return (
    <section>
      <h2>{text.gcode.label}</h2>
      <p className="soft">{fill(text.gcode.lines, { n: showNumber(lines, 0), size: showAmount({ value: gcode.length, unit: 'byte', from: '' }) })}</p>
      <pre className="gcode" tabIndex={0} aria-label={text.gcode.label}>
        {gcode}
      </pre>
    </section>
  );
}
