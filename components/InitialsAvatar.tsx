import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Star } from 'lucide-react-native';
import { useSplittyStore } from '../store/useSplittyStore';

interface InitialsAvatarProps {
    name: string;
    avatarUrl?: string;
    size?: number;
    fontSize?: number;
    isLocal?: boolean;
}

export const InitialsAvatar: React.FC<InitialsAvatarProps> = ({
    name,
    avatarUrl,
    size = 44,
    fontSize,
    isLocal = false,
}) => {
    const raised = useSplittyStore(s => s.designPreference === 'skeuomorphic');
    const hash = [...name].reduce((acc, c) => (31 * acc + c.charCodeAt(0)) | 0, 0);
    const tile = Math.abs(hash) % 8 + (raised ? 8 : 0);

    const renderBadge = () => {
        if (!isLocal) return null;
        const badgeSize = size * 0.35;
        return (
            <View style={[
                styles.localBadge,
                {
                    width: badgeSize,
                    height: badgeSize,
                    borderRadius: badgeSize / 2,
                    bottom: -2,
                    right: -2,
                    borderColor: '#FFFFFF', // Use white border for the cut-out effect
                }
            ]}>
                <Star size={badgeSize * 0.65} color="#FFFFFF" fill="#FFFFFF" />
            </View>
        );
    };

    if (avatarUrl) {
        return (
            <View style={styles.container}>
                <Image
                    source={{ uri: avatarUrl }}
                    style={[styles.base, { width: size, height: size, borderRadius: size / 2 }]}
                />
                {renderBadge()}
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }}>
                <Image source={require('../assets/portraits.png')} style={{
                    width: size * 4, height: size * 4, position: 'absolute',
                    left: -(tile % 4) * size, top: -Math.floor(tile / 4) * size
                }} />
            </View>
            {renderBadge()}
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        position: 'relative',
    },
    base: {
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    initials: {
        color: '#FFFFFF',
        fontWeight: '700',
        letterSpacing: 0.5,
    },
    localBadge: {
        position: 'absolute',
        backgroundColor: '#F59E0B', // Amber 500 for the star background
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
    },
});
