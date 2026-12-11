// Firestore는 운동기록 창을 열 때만 불러와요. 첫 화면 번들에 들어가지 않게 따로 둬요.
import { getFirestore } from "firebase/firestore";
import { firebaseApp } from "./firebase";

export const db = getFirestore(firebaseApp);
