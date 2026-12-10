// SPDX-License-Identifier: GPL-3.0-or-later
// Shell.GLSLEffect's API on every GNOME. GNOME 51 removed it for
// Clutter.ShaderEffect, which takes one static snippet per class and sets
// uniforms by name. Subclasses implement buildPipeline() (not the vfunc,
// which only exists on 50) and call add_glsl_snippet there; uniform
// "locations" are names on 51, ints on 50, and go straight back in.

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

const LEGACY = typeof Shell.GLSLEffect === 'function';

function snippet(hook, declarations, code, isReplace) {
    const s = Cogl.Snippet.new(hook, declarations, isReplace ? null : code);
    if (isReplace)
        s.set_replace(code);
    return s;
}

export const GLSLEffect = LEGACY
    ? GObject.registerClass({GTypeName: 'SuperGGLSLEffect'}, class SuperGGLSLEffect extends Shell.GLSLEffect {
        vfunc_build_pipeline() {
            this.buildPipeline();
        }

        buildPipeline() {}
    })
    : GObject.registerClass({GTypeName: 'SuperGGLSLEffect'}, class SuperGGLSLEffect extends Clutter.ShaderEffect {
        // Clutter asks once per GType and keeps the snippet for the class.
        vfunc_get_static_snippet() {
            this._snippet = null;
            this.buildPipeline();
            return this._snippet ?? Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, '', '');
        }

        buildPipeline() {}

        add_glsl_snippet(hook, declarations, code, isReplace) {
            this._snippet = snippet(hook, declarations ?? '', code ?? '', isReplace);
        }

        get_uniform_location(name) {
            return name;
        }
    });
