import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useRegistrationStatus } from './useRegistrationStatus';

const mock = vi.hoisted(() => ({ listener: undefined as undefined | ((snapshot: { exists: () => boolean; data: () => unknown }) => void), unsubscribe: vi.fn() }));
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    doc: vi.fn(),
    onSnapshot: vi.fn((_ref, listener) => { mock.listener = listener; return mock.unsubscribe; }),
}));

describe('registration status', () => {
    afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });
    it('transitions at opening and closing and stops listening on unmount', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
        const { result, unmount } = renderHook(() => useRegistrationStatus());
        expect(result.current.status).toBe('loading');
        act(() => mock.listener?.({ exists: () => true, data: () => ({
            registrationOpenTime: '2026-01-01T00:00:02Z',
            registrationCloseTime: '2026-01-01T00:00:04Z',
            manualOverride: false, isManuallyOpen: false,
        }) }));
        expect(result.current.status).toBe('before');
        expect(result.current.countdown?.seconds).toBe(2);
        act(() => vi.advanceTimersByTime(2000));
        expect(result.current.status).toBe('open');
        expect(result.current.countdown).toBeNull();
        act(() => vi.advanceTimersByTime(2000));
        expect(result.current.status).toBe('closed');
        unmount();
        expect(mock.unsubscribe).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });
});