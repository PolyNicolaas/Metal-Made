import text from '../config/text.json';
import { fill, showAmount, showNumber } from '../ui/format';
import { Fold } from '../ui/Fold';

/** The program as the mill will read it. */
export function GcodeView({ gcode }: { gcode: string }) {
  const lines = gcode.split('\n').length - 1;
  return (
    <Fold title={text.gcode.label} note={fill(text.gcode.lines, { n: showNumber(lines, 0), size: showAmount({ value: gcode.length, unit: 'byte', from: '' }) })}>
      <pre className="gcode" tabIndex={0} aria-label={text.gcode.label}>
        {gcode}
      </pre>
    </Fold>
  );
}
