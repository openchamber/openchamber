import { useTabletLayout } from '@/lib/device';
import { useUIStore } from '@/stores/useUIStore';

export const usePhoneLayout = (): boolean => {
    const isMobile = useUIStore((state) => state.isMobile);
    const { enabled: isTablet } = useTabletLayout();
    return isMobile && !isTablet;
};
