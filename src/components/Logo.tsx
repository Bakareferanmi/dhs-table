import { View } from 'react-native';

/** DHS Table mark: a 2x2 timetable grid with one period placed. */
export function Logo({ size = 96 }: { size?: number }) {
  const pad = size * 0.22, gap = size * 0.08, cell = (size - 2 * pad - gap) / 2;
  const sq = (color: string) => <View style={{ width: cell, height: cell, borderRadius: cell * 0.25, backgroundColor: color }} />;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="DHS Table logo"
      style={{ width: size, height: size, borderRadius: size * 0.25, backgroundColor: '#111', padding: pad, flexDirection: 'row', flexWrap: 'wrap', gap }}>
      {sq('#fff')}{sq('#fff')}{sq('#fff')}{sq('#2BB89A')}
    </View>
  );
}
