import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTopBannerShown } from './TopBannerArea';
import { colors } from '../../theme/colors';

type HeaderPart = (props: { canGoBack: boolean; tintColor?: string }) => React.ReactNode;

type Props = {
  options: { title?: string; headerTitle?: unknown; headerLeft?: HeaderPart; headerRight?: HeaderPart };
  route: { name: string };
  back?: unknown;
};

/**
 * Stack header drawn in the app: on Android for every screen, on iOS where the iOS 26 glass behind buttons is unwanted.
 * The native Android one pads for the camera cutout from the whole window wherever it sits, so a banner above it doubled
 * the gap; this one clears the status bar only when no banner already does.
 */
export default function AppHeader({ options, route, back }: Props) {
  const title = typeof options.headerTitle === 'string' ? options.headerTitle : options.title ?? route.name;
  const insets = useSafeAreaInsets();
  const bannerShown = useTopBannerShown();
  const part = { canGoBack: !!back, tintColor: colors.slate[900] };
  const centered = Platform.OS === 'ios';
  return (
    <View style={[styles.safe, { paddingTop: bannerShown ? 0 : insets.top }]}>
      <View style={styles.row}>
        {centered ? <View style={styles.side}>{options.headerLeft?.(part)}</View> : options.headerLeft?.(part)}
        <Text style={[styles.title, centered && styles.titleCentered]} numberOfLines={1} accessibilityRole="header">{title}</Text>
        {centered ? <View style={[styles.side, styles.sideRight]}>{options.headerRight?.(part)}</View> : options.headerRight?.(part)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { backgroundColor: colors.white },
  row: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  title: { flex: 1, fontWeight: '600', fontSize: 17, color: colors.slate[900], marginLeft: 8 },
  titleCentered: { marginLeft: 0, textAlign: 'center' },
  // Equal side widths keep the iOS title centred; two buttons and their gap fit.
  side: { width: 80, flexDirection: 'row', alignItems: 'center' },
  sideRight: { justifyContent: 'flex-end' },
});
