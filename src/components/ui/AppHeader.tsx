import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
 * Stack header for Android, drawn in the app rather than natively.
 * The native one pads for the camera cutout from the whole window wherever it sits, so a banner above it doubled
 * the gap; this one clears the status bar only when no banner already does.
 */
export default function AppHeader({ options, route, back }: Props) {
  const title = typeof options.headerTitle === 'string' ? options.headerTitle : options.title ?? route.name;
  const insets = useSafeAreaInsets();
  const bannerShown = useTopBannerShown();
  const part = { canGoBack: !!back, tintColor: colors.slate[900] };
  return (
    <View style={[styles.safe, { paddingTop: bannerShown ? 0 : insets.top }]}>
      <View style={styles.row}>
        {options.headerLeft?.(part)}
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
        {options.headerRight?.(part)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { backgroundColor: colors.white },
  row: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  title: { flex: 1, fontWeight: '600', fontSize: 17, color: colors.slate[900], marginLeft: 8 },
});
