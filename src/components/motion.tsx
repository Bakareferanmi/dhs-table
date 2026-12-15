// Small motion kit built on React Native's own Animated API (no native dependencies, so it ships over the air).
// Everything animates opacity and transform only, and runs on the native thread, so it stays smooth even
// while the timetable solver is busy on the JS thread.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, useWindowDimensions, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

/** Fades and lifts its children in when it mounts. `i` staggers siblings. */
export function Rise({ i = 0, children, style, distance = 14 }: { i?: number; children: ReactNode; style?: StyleProp<ViewStyle>; distance?: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.timing(v, { toValue: 1, duration: 420, delay: Math.min(i, 14) * 50, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, i]);
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>{children}</Animated.View>;
}

/** A pressable that gives a little spring when touched. `style` goes on the inner view, `wrap` on the touch target. */
export function Pressy({ children, style, wrap, scale = 0.96, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; wrap?: StyleProp<ViewStyle>; scale?: number; children?: ReactNode }) {
  const v = useRef(new Animated.Value(1)).current;
  const to = (n: number) => Animated.spring(v, { toValue: n, speed: 50, bounciness: 7, useNativeDriver: true }).start();
  return (
    <Pressable {...rest} style={wrap} onPressIn={e => { to(scale); rest.onPressIn?.(e); }} onPressOut={e => { to(1); rest.onPressOut?.(e); }}>
      <Animated.View style={[style, { transform: [{ scale: v }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/** Slides a sheet up from the bottom over a fading scrim, and slides it away again on close. */
export function Sheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: ReactNode }) {
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.spring(v, { toValue: 1, speed: 16, bounciness: 3, useNativeDriver: true }).start();
    } else {
      Animated.timing(v, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(({ finished }) => { if (finished) setMounted(false); });
    }
  }, [visible, v]);
  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,15,20,.38)', opacity: v }]}><Pressable style={{ flex: 1 }} onPress={onClose} /></Animated.View>
      <Animated.View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] }}>{children}</Animated.View>
    </Modal>
  );
}

/** Three dots that pulse in turn. */
export function Dots({ color = '#fff' }: { color?: string }) {
  const vals = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;
  useEffect(() => {
    const loops = vals.map((v, i) => Animated.loop(Animated.sequence([Animated.delay(i * 140), Animated.timing(v, { toValue: 1, duration: 320, useNativeDriver: true }), Animated.timing(v, { toValue: 0.3, duration: 320, useNativeDriver: true }), Animated.delay((2 - i) * 140)])));
    loops.forEach(l => l.start());
    return () => loops.forEach(l => l.stop());
  }, [vals]);
  return <View style={{ flexDirection: 'row', gap: 6, height: 18, alignItems: 'center' }}>{vals.map((v, i) => <Animated.View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color, opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0.3, 1], outputRange: [0.8, 1.25] }) }] }} />)}</View>;
}

/** Springs from small to full size when it appears. */
export function Pop({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(v, { toValue: 1, speed: 14, bounciness: 10, useNativeDriver: true }).start(); }, [v]);
  return <Animated.View style={[style, { opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }]}>{children}</Animated.View>;
}

/** A tab row whose underline glides to the selected tab. */
export function Tabs<T extends string>({ items, value, onChange, color, muted, ink }: { items: readonly T[]; value: T; onChange: (t: T) => void; color: string; muted: string; ink: string }) {
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const idx = items.indexOf(value);
  useEffect(() => { if (w) Animated.spring(x, { toValue: idx * (w / items.length), speed: 18, bounciness: 5, useNativeDriver: true }).start(); }, [idx, w, items.length, x]);
  return (
    <View style={{ flexDirection: 'row' }} onLayout={e => setW(e.nativeEvent.layout.width)}>
      {items.map(t => <Pressable key={t} onPress={() => onChange(t)} style={{ flex: 1, alignItems: 'center', paddingVertical: 12 }}><Animated.Text style={{ fontSize: 14, fontWeight: t === value ? '800' : '600', color: t === value ? ink : muted }}>{t}</Animated.Text></Pressable>)}
      {w ? <Animated.View style={{ position: 'absolute', bottom: 0, left: 0, width: w / items.length, alignItems: 'center', transform: [{ translateX: x }] }}><View style={{ width: 22, height: 3, borderRadius: 2, backgroundColor: color }} /></Animated.View> : null}
    </View>
  );
}

/** Native-driven spinning ring + pulsing card shown while the timetable solver runs. */
export function GeneratingOverlay({ visible, color, bg = '#FFFFFF', ink = '#17212B', label = 'Generating timetable' }: { visible: boolean; color: string; bg?: string; ink?: string; label?: string }) {
  const spin = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      Animated.timing(fade, { toValue: 0, duration: 150, useNativeDriver: true }).start();
      return;
    }
    Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    spin.setValue(0);
    pulse.setValue(0);
    const spinLoop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true }));
    const pulseLoop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    spinLoop.start();
    pulseLoop.start();
    return () => { spinLoop.stop(); pulseLoop.stop(); };
  }, [visible, spin, pulse, fade]);

  if (!visible) return null;
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.06] });

  return (
    <Animated.View pointerEvents="auto" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10, 15, 20, 0.28)', alignItems: 'center', justifyContent: 'center', opacity: fade, zIndex: 50 }]}>
      <Animated.View style={{ backgroundColor: bg, borderRadius: 20, paddingHorizontal: 28, paddingVertical: 22, alignItems: 'center', gap: 14, shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 8, transform: [{ scale }] }}>
        <Animated.View style={{ width: 42, height: 42, borderRadius: 21, borderWidth: 3.5, borderColor: '#E4E9EE', borderTopColor: color, transform: [{ rotate }] }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Animated.Text style={{ fontSize: 14, fontWeight: '800', color: ink }}>{label}</Animated.Text>
          <Dots color={color} />
        </View>
      </Animated.View>
    </Animated.View>
  );
}
