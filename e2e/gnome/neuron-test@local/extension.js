// Test only (e2e/gnome): lets the test call org.gnome.Shell.Eval and take screenshots.
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class NeuronTest extends Extension {
    enable() {
        global.context.unsafe_mode = true;
    }

    disable() {}
}
