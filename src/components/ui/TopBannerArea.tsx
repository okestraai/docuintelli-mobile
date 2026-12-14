import React, { createContext, useContext, useState } from 'react';
import { View } from 'react-native';

const BannerShownContext = createContext(false);

/** True while a banner sits above the screens and already clears the status bar. */
export const useTopBannerShown = () => useContext(BannerShownContext);

/** Holds the app-wide banners and tells the screens below whether any is showing. */
export default function TopBannerArea({ banners, children }: { banners: React.ReactNode; children: React.ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <BannerShownContext.Provider value={shown}>
      <View onLayout={(e) => setShown(e.nativeEvent.layout.height > 0)}>{banners}</View>
      {children}
    </BannerShownContext.Provider>
  );
}
