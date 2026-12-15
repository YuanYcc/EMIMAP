package org.emimap.android;

import static android.opengl.EGL14.*;
import static android.opengl.GLES20.*;

import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLSurface;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;

/** A pbuffer workload with a readback barrier. It does not estimate the physical panel refresh rate. */
final class GlTest {

  private static final String VS = "attribute vec2 v;void main(){gl_Position=vec4(v,0.,1.);}";
  private static final String FS =
    "precision mediump float; uniform float t; void main(){" +
    "vec2 p=gl_FragCoord.xy/256.0;float c=t;for(int i=0;i<12;i++){c=sin(c+p.x*float(i+2))*cos(p.y+c);}" +
    "gl_FragColor=vec4(abs(c),p,1.0);}";

  private static void require(boolean ok) {
    if (!ok) throw new IllegalStateException("设备不支持所需图形能力");
  }

  private static void attach(int program, int type, String shader) {
    int id = glCreateShader(type);
    require(id != 0);
    try {
      glShaderSource(id, shader);
      glCompileShader(id);
      int[] result = new int[1];
      glGetShaderiv(id, GL_COMPILE_STATUS, result, 0);
      require(result[0] != 0);
      glAttachShader(program, id);
    } finally {
      glDeleteShader(id);
    }
  }

  static double measure(BenchEngine run) {
    EGLDisplay display = eglGetDisplay(EGL_DEFAULT_DISPLAY);
    require(display != EGL_NO_DISPLAY && eglInitialize(display, new int[2], 0, new int[2], 0));
    EGLSurface target = EGL_NO_SURFACE;
    EGLContext context = EGL_NO_CONTEXT;
    int program = 0;
    try {
      int[] options = {
        EGL_SURFACE_TYPE,
        EGL_PBUFFER_BIT,
        EGL_RENDERABLE_TYPE,
        EGL_OPENGL_ES2_BIT,
        EGL_RED_SIZE,
        8,
        EGL_GREEN_SIZE,
        8,
        EGL_BLUE_SIZE,
        8,
        EGL_ALPHA_SIZE,
        8,
        EGL_NONE,
      };
      EGLConfig[] configs = new EGLConfig[1];
      int[] count = new int[1];
      require(eglChooseConfig(display, options, 0, configs, 0, 1, count, 0) && count[0] > 0);
      context = eglCreateContext(
        display,
        configs[0],
        EGL_NO_CONTEXT,
        new int[] { EGL_CONTEXT_CLIENT_VERSION, 2, EGL_NONE },
        0
      );
      require(context != EGL_NO_CONTEXT);
      target = eglCreatePbufferSurface(
        display,
        configs[0],
        new int[] { EGL_WIDTH, 256, EGL_HEIGHT, 256, EGL_NONE },
        0
      );
      require(target != EGL_NO_SURFACE && eglMakeCurrent(display, target, target, context));
      program = glCreateProgram();
      require(program != 0);
      attach(program, GL_VERTEX_SHADER, VS);
      attach(program, GL_FRAGMENT_SHADER, FS);
      glLinkProgram(program);
      int[] linked = new int[1];
      glGetProgramiv(program, GL_LINK_STATUS, linked, 0);
      require(linked[0] != 0);
      glUseProgram(program);
      glViewport(0, 0, 256, 256);
      int vertex = glGetAttribLocation(program, "v"),
        time = glGetUniformLocation(program, "t");
      require(vertex >= 0 && time >= 0);
      FloatBuffer verts = ByteBuffer.allocateDirect(24).order(ByteOrder.nativeOrder()).asFloatBuffer();
      verts.put(new float[] { -1, -1, 3, -1, -1, 3 }).position(0);
      glEnableVertexAttribArray(vertex);
      glVertexAttribPointer(vertex, 2, GL_FLOAT, false, 0, verts);
      ByteBuffer pixel = ByteBuffer.allocateDirect(4);
      long start = 0;
      for (int i = 0; i <= 24; i++) {
        run.check();
        if (i == 1) start = System.nanoTime();
        glUniform1f(time, (float) i / 24f);
        glDrawArrays(GL_TRIANGLES, 0, 3);
        pixel.position(0);
        glReadPixels(50, 64, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, pixel);
        require(glGetError() == GL_NO_ERROR && (pixel.get(3) & 255) == 255 && (pixel.get(1) & 255) > 0);
      }
      return BenchEngine.perSecond(24, start);
    } finally {
      if (program != 0) glDeleteProgram(program);
      eglMakeCurrent(display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
      if (target != EGL_NO_SURFACE) eglDestroySurface(display, target);
      if (context != EGL_NO_CONTEXT) eglDestroyContext(display, context);
      eglTerminate(display);
      eglReleaseThread();
    }
  }
}
