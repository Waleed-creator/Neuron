// Test-only facilities for the isolated compositor.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class NeuronTest extends Extension {
    enable() {
        global.context.unsafe_mode = true;
        global.neuronTrace = (interrupt = false) => {
            global.neuronInterrupted = false;
            this.timeline?.stop();
            global.neuronFrames = [];
            const timeline = new Clutter.Timeline({actor:global.stage, duration:2500});
            this.timeline = timeline;
            timeline.connect('new-frame', () => {
                const actor=global.get_window_actors().find(a=>a.meta_window.get_title()==='NEURON Master Window');
                if (!actor?.mapped || !actor.opacity) return;
                const [x,y]=actor.get_transformed_position(), [w,h]=actor.get_transformed_size();
                const rect=actor.meta_window.get_frame_rect();
                const sx=w/actor.width, sy=h/actor.height;
                // A frameless native surface still includes transparent GTK resize margins.
                const left=rect.x-actor.x, top=rect.y-actor.y;
                const [cx,cy,cw,ch]=actor.has_clip?actor.get_clip():[0,0,actor.width,actor.height];
                const l=Math.max(left,cx), t=Math.max(top,cy);
                const width=Math.max(0,Math.min(left+rect.width,cx+cw)-l);
                const height=Math.max(0,Math.min(top+rect.height,cy+ch)-t);
                if (interrupt && !global.neuronInterrupted && width > rect.width*.23 && width < rect.width*.6) {
                    global.neuronInterrupted = true;
                    actor.meta_window.delete(global.get_current_time());
                }
                global.neuronFrames.push([Math.round(GLib.get_monotonic_time()/1000),x+l*sx,y+t*sy,width*sx,height*sy]);
            });
            timeline.start();
        };
    }

    disable() {
        this.timeline?.stop();
        delete global.neuronFrames;
        delete global.neuronTrace;
        delete global.neuronInterrupted;
    }
}
