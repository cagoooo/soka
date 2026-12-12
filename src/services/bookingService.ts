import { runTransaction, doc, collection, serverTimestamp, type Timestamp } from 'firebase/firestore';
import { db, auth } from '../firebase';
import type { BookingState } from '../types';

export interface UserDetails {
    name: string;
    studentId?: string;
}

// Helper for random delay to prevent thundering herd
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const submitBooking = async (selection: BookingState, userDetails: UserDetails) => {
    if (!auth.currentUser) throw new Error("Must be logged in");

    const MAX_RETRIES = 5;
    let attempt = 0;

    while (attempt < MAX_RETRIES) {
        try {
            const bookingRef = doc(collection(db, 'bookings'));

            await runTransaction(db, async (transaction) => {
                // 1. Identify slots to book
                const slotsToBook: string[] = [];
                if (selection.selectedC) slotsToBook.push(selection.selectedC);
                if (selection.selectedD) slotsToBook.push(selection.selectedD);
                if (selection.selectedA) slotsToBook.push(selection.selectedA);
                if (selection.selectedB) slotsToBook.push(selection.selectedB);

                if (slotsToBook.length === 0) throw new Error("No sessions selected");

                // 2. Read all slots fresh
                const slotDocs = await Promise.all(slotsToBook.map(id => transaction.get(doc(db, 'slots', id))));

                // 3. Check capacity
                slotDocs.forEach(slotDoc => {
                    if (!slotDoc.exists()) throw new Error(`Slot ${slotDoc.id} not found`);
                    const data = slotDoc.data();
                    if (data.booked >= data.capacity) {
                        throw new Error(`場次 ${data.name} 已額滿，請重新選擇。`);
                    }
                });

                // 4. Updates
                // Increment booked count
                slotDocs.forEach(slotDoc => {
                    const data = slotDoc.data();
                    if (!data) throw new Error("Slot data missing");
                    transaction.update(slotDoc.ref, {
                        booked: data.booked + 1
                    });
                });

                // Create booking record
                transaction.set(bookingRef, {
                    userId: auth.currentUser!.uid,
                    userName: userDetails.name,
                    // phone and email removed per requirement
                    slots: slotsToBook,
                    selectionData: selection,
                    timestamp: serverTimestamp(),
                    status: 'confirmed'
                });
            });

            return bookingRef.id; // Success!

        } catch (error) {
            console.warn(`Booking attempt ${attempt + 1} failed:`, error);

            // If it's a specific logic error (like "Full"), throw immediately, don't retry.
            if (error instanceof Error && error.message.includes('已額滿')) {
                throw error;
            }

            attempt++;
            if (attempt >= MAX_RETRIES) {
                throw new Error("System is busy (Max Retries), please try again.");
            }

            // Exponential Backoff + Jitter
            const waitTime = Math.pow(2, attempt) * 100 + Math.random() * 200;
            await delay(waitTime);
        }
    }
    throw new Error("Unexpected booking failure");
};

export interface BookingRecord {
    id: string; // Firestore Document ID
    bookingId: string; // Human-readable ID (e.g. SOKA-2026-XYZ)
    name: string;
    // phone and email removed
    studentId?: string; // Optional for compatibility with old records
    department?: string; // Optional for compatibility with old records
    slots: string[];
    timestamp: Timestamp | null;
    status: 'confirmed' | 'cancelled';
}
// We might want to include expanded slot details later, but for now IDs are stored


import { getDocs, query, orderBy, onSnapshot } from 'firebase/firestore';

export const getAllBookings = async (): Promise<BookingRecord[]> => {
    // Assuming 'bookings' collection exists. 
    // If not, it will return empty, which is fine for initial state.
    const q = query(collection(db, 'bookings'), orderBy('timestamp', 'desc'));
    const querySnapshot = await getDocs(q);

    return querySnapshot.docs.map(doc => {
        const data = doc.data();
        return {
            id: doc.id,
            bookingId: data.bookingId || 'UNKNOWN',
            name: data.userName || data.name || 'Unknown',
            // Phone and Email removed
            studentId: data.studentId || '',
            department: data.department || '',
            slots: data.slots || [],
            timestamp: data.timestamp,
            status: (data.status as 'confirmed' | 'cancelled') || 'confirmed'
        } as BookingRecord;
    });
};

export const subscribeToBookings = (onUpdate: (data: BookingRecord[]) => void) => {
    const q = query(collection(db, 'bookings'), orderBy('timestamp', 'desc'));

    // Return the unsubscribe function
    return onSnapshot(q, (snapshot) => {
        const bookings = snapshot.docs.map(doc => {
            const data = doc.data();
            return {
                id: doc.id,
                bookingId: data.bookingId || 'UNKNOWN',
                name: data.userName || data.name || 'Unknown',
                studentId: data.studentId || '',
                department: data.department || '',
                slots: data.slots || [],
                timestamp: data.timestamp,
                status: (data.status as 'confirmed' | 'cancelled') || 'confirmed'
            } as BookingRecord;
        });
        onUpdate(bookings);
    }, (error) => {
        console.error("Error watching bookings:", error);
    });
};
