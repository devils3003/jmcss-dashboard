import { useEffect, useRef } from 'react';
import { supabase } from '../supabaseClient';

export function useIdleLogout(timeoutMinutes = 30, isAuthenticated = false) {
    const timerRef = useRef(null);

    useEffect(() => {
        if (!isAuthenticated) return;

        const timeoutMs = timeoutMinutes * 60 * 1000;

        const handleSignOut = async () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
            }
            await supabase.auth.signOut();
        };

        const resetTimer = () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
            }
            timerRef.current = setTimeout(handleSignOut, timeoutMs);
        };

        const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
        events.forEach((eventName) => {
            window.addEventListener(eventName, resetTimer, { passive: true });
        });

        resetTimer();

        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
            }
            events.forEach((eventName) => {
                window.removeEventListener(eventName, resetTimer);
            });
        };
    }, [timeoutMinutes, isAuthenticated]);
}