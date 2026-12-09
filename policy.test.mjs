import test from "node:test";
import assert from "node:assert/strict";
import {compose,passes} from "./policy.mjs";
test("the direct variant passes both styles",()=>{for(const style of ["plain","ceremony"])assert.equal(passes(compose("direct",style)),true);});
test("the committee variant fails the immediate greeting rubric",()=>assert.equal(passes(compose("bureaucratic","plain")),false));
test("a long greeting or an unrelated string cannot pass",()=>{assert.equal(passes("Good morning! "+"a".repeat(50)),false);assert.equal(passes("Good night!"),false);});
