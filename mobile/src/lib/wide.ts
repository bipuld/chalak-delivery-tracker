import { useWindowDimensions } from 'react-native';

/** Room for a side menu and columns: tablets lying down and computers. */
export const useWide = () => useWindowDimensions().width >= 900;
