import { render } from "solid-js/web";
import "./styles.css";
import { installAppearance } from "./ui/Appearance";
import { App } from "./App";

const root = document.getElementById("root");
if (root) render(() => { installAppearance(); return <App />; }, root);
